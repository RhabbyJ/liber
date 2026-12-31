import { prisma } from "@liber/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "../core/db";
import { runDueJobs } from "../jobs/runner";
import { person, undone } from "../test/database";
import { jobs } from "./jobs";
import { openSignIn, queueSignIn, retrySignIn, stuckSignIns, TRIES, updateSignIns } from "./sign-in";

const { updateUserById } = vi.hoisted(() => ({ updateUserById: vi.fn() }));
vi.mock("../supabase", () => ({ createSupabaseAdminClient: () => ({ auth: { admin: { updateUserById } } }) }));

const soon = () => Date.now() + 5_000;
const answers = (error: Error | null) => { updateUserById.mockResolvedValue({ error }); };
beforeEach(() => { updateUserById.mockReset(); answers(null); });

const suspend = (tx: Tx, id: string) => tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date() }, where: { id } });
const restore = (tx: Tx, id: string) => tx.user.update({ data: { status: "ACTIVE", suspendedAt: null }, where: { id } });
const rows = (tx: Tx, userId: string) => tx.authOperation.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }], where: { userId } });
/** In a test every row has the time of its transaction, so the order is set by hand. */
const older = (tx: Tx, userId: string, minutes: number) =>
  tx.$executeRaw`UPDATE public."AuthOperation" SET "createdAt" = "createdAt" - make_interval(mins => ${minutes}::integer) WHERE "userId" = ${userId}::uuid`;

describe("telling the login service", () => {
  it("blocks a suspended person and lets a restored one in again", () => undone(async (tx) => {
    const id = await person(tx, ["BUYER"]);
    await suspend(tx, id);
    await queueSignIn(tx, id, "BAN_USER");
    expect(await openSignIn(id)).toMatchObject({ failed: false, givenUp: false });
    expect(await updateSignIns({ deadline: soon(), userId: id })).toEqual({ failed: 0, updated: 1 });
    expect(updateUserById).toHaveBeenLastCalledWith(id, { ban_duration: "876000h" });
    expect(await openSignIn(id)).toBeNull();

    await older(tx, id, 1);
    await restore(tx, id);
    await queueSignIn(tx, id, "UNBAN_USER");
    await updateSignIns({ deadline: soon(), userId: id });
    expect(updateUserById).toHaveBeenLastCalledWith(id, { ban_duration: "none" });
    expect(updateUserById).toHaveBeenCalledTimes(2);
  }));

  it("never lets a suspension that is stuck arrive after it was lifted", () => undone(async (tx) => {
    const id = await person(tx, ["BUYER"]);
    answers(new Error("Service unavailable"));
    await suspend(tx, id);
    await queueSignIn(tx, id, "BAN_USER");
    await updateSignIns({ deadline: soon(), userId: id });
    await older(tx, id, 5);

    await restore(tx, id);
    await queueSignIn(tx, id, "UNBAN_USER");
    answers(null);
    updateUserById.mockClear();
    await updateSignIns({ deadline: soon(), userId: id });
    expect(updateUserById.mock.calls).toEqual([[id, { ban_duration: "none" }]]);
    expect((await rows(tx, id)).map(({ status }) => status)).toEqual(["COMPLETED", "COMPLETED"]);
  }));

  it("lets one that is just being told finish first, and then says what is true now", () => undone(async (tx) => {
    const id = await person(tx, ["BUYER"]);
    await suspend(tx, id);
    await queueSignIn(tx, id, "BAN_USER");
    // Another request is telling Supabase about the suspension at this moment.
    await tx.authOperation.updateMany({ data: { attempts: 1, leaseUntil: new Date(Date.now() + 60_000), status: "PROCESSING" }, where: { userId: id } });
    await older(tx, id, 1);
    await restore(tx, id);
    await queueSignIn(tx, id, "UNBAN_USER");
    expect(await updateSignIns({ deadline: soon(), userId: id })).toEqual({ failed: 0, updated: 0 });

    // It died on the way. Its turn comes again, and since the account is active nothing is said for it.
    await tx.authOperation.updateMany({ data: { leaseUntil: new Date(Date.now() - 1_000) }, where: { status: "PROCESSING", userId: id } });
    expect(await updateSignIns({ deadline: soon(), userId: id })).toEqual({ failed: 0, updated: 2 });
    expect(updateUserById.mock.calls).toEqual([[id, { ban_duration: "none" }]]);
  }));

  it("waits longer after every failure and does not try before its time", () => undone(async (tx) => {
    const id = await person(tx, ["BUYER"]);
    answers(new Error("Service unavailable for somebody@example.com"));
    await suspend(tx, id);
    await queueSignIn(tx, id, "BAN_USER");
    const waits: number[] = [];
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await updateSignIns({ deadline: soon(), userId: id });
      const [row] = await rows(tx, id);
      expect(row).toMatchObject({ attempts: attempt, leaseUntil: null, status: "FAILED" });
      expect(row.lastError).toBe("Service unavailable for [email]");
      waits.push(Math.round((row.nextAttemptAt!.getTime() - Date.now()) / 60_000));
      expect(await updateSignIns({ deadline: soon(), userId: id })).toEqual({ failed: 0, updated: 0 });
      await tx.authOperation.update({ data: { nextAttemptAt: new Date(Date.now() - 60_000) }, where: { id: row.id } });
    }
    expect(waits).toEqual([2, 4, 8]);
  }));

  it("stands on the health page when it is refused again and again, until an admin's try works", () => undone(async (tx) => {
    await tx.$executeRaw`DELETE FROM public."JobRun"`;
    await tx.authOperation.deleteMany();
    const id = await person(tx, ["BUYER"]);
    answers(new Error("Service unavailable"));
    await suspend(tx, id);
    await queueSignIn(tx, id, "BAN_USER");
    await tx.authOperation.updateMany({ data: { attempts: TRIES - 1 }, where: { userId: id } });

    const [failure] = await runDueJobs(jobs);
    expect(failure).toMatchObject({ error: "The login service refused 1 account for hours. The desk names it.", ok: false });
    expect(await openSignIn(id)).toMatchObject({ failed: true, givenUp: true });
    expect(await stuckSignIns()).toMatchObject([{ person: { id }, suspended: true }]);
    // Nobody tries any more, and it still stands there.
    updateUserById.mockClear();
    await tx.$executeRaw`UPDATE public."JobRun" SET "startedAt" = "startedAt" - interval '1 hour'`;
    expect((await runDueJobs(jobs))[0].ok).toBe(false);
    expect(updateUserById).not.toHaveBeenCalled();

    expect(await retrySignIn(id)).toEqual({ failed: 1, updated: 0 });
    expect(await openSignIn(id)).toMatchObject({ failed: true, givenUp: false });
    answers(null);
    expect(await retrySignIn(id)).toEqual({ failed: 0, updated: 1 });
    expect(await stuckSignIns()).toEqual([]);
    await tx.$executeRaw`UPDATE public."JobRun" SET "startedAt" = "startedAt" - interval '1 hour'`;
    expect((await runDueJobs(jobs))[0]).toMatchObject({ ok: true });
  }));

  it("does nothing for somebody else's changes when it is asked about one person", () => undone(async (tx) => {
    const [one, other] = [await person(tx, ["BUYER"]), await person(tx, ["BUYER"])];
    for (const id of [one, other]) { await suspend(tx, id); await queueSignIn(tx, id, "BAN_USER"); }
    await updateSignIns({ deadline: soon(), userId: one });
    expect(await prisma.authOperation.count({ where: { status: "PENDING", userId: other } })).toBe(1);
  }));
});
