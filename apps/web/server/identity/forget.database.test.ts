import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "../core/db";
import { person, undone } from "../test/database";
import { checkedId } from "./checked";
import { forgetOldIds } from "./forget";

vi.mock("../core/report", () => ({ reportError: vi.fn() }));

/** The sessions that Stripe was asked to delete, and those it has deleted before. */
let deleted: string[];
beforeEach(() => {
  deleted = [];
  vi.stubEnv("STRIPE_SECRET_KEY", "placeholder");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "placeholder");
  vi.stubGlobal("fetch", async (address: string, { method }: RequestInit) => {
    const [, id] = /verification_sessions\/([^/?]+)/.exec(address)!;
    if (method === "GET") return Response.json({ id, redaction: id!.startsWith("before") ? { status: "redacted" } : null });
    if (/^(before|busy)/.test(id!)) return Response.json({ error: { type: "invalid_request_error" } }, { status: 400 });
    deleted.push(id!);
    return Response.json({ id });
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const DAY = 86_400_000;
async function check(tx: Tx, name: string, { days = 0, status, until = 100 }: { days?: number; status: "FAILED" | "PAID" | "PROCESSING" | "REFUNDED" | "VERIFIED"; until?: number }) {
  const userId = await person(tx, ["SELLER"]);
  const session = `${name}_${userId}`;
  const { id } = await tx.identityCheck.create({
    data: {
      amountCents: 1_900, paidAt: new Date(), status, userId, verificationSessionId: session,
      ...(status === "VERIFIED" ? { expiresAt: new Date(Date.now() + until * DAY), nameOnId: "TEST PERSON", verifiedAt: new Date() } : {}),
    },
    select: { id: true },
  });
  await tx.$executeRaw`UPDATE public."IdentityCheck" SET "updatedAt" = ${new Date(Date.now() - days * DAY)} WHERE id = ${id}`;
  return { id, session, userId };
}
const isForgotten = async (tx: Tx, { id }: { id: string }) => (await tx.identityCheck.findUniqueOrThrow({ where: { id } })).redactedAt !== null;

describe("IDs at Stripe", () => {
  it("are deleted once nobody needs them, and one that counts is not", () => undone(async (tx) => {
    const [counts, over, back, left, lately] = [
      await check(tx, "counts", { days: 200, status: "VERIFIED" }), await check(tx, "over", { status: "VERIFIED", until: -1 }), await check(tx, "back", { status: "REFUNDED" }),
      await check(tx, "left", { days: 91, status: "FAILED" }), await check(tx, "lately", { days: 5, status: "PAID" }),
    ];
    await forgetOldIds(Date.now() + 20_000);
    for (const one of [over, back, left]) {
      expect(deleted).toContain(one.session);
      expect(await isForgotten(tx, one)).toBe(true);
    }
    for (const one of [counts, lately]) expect(await isForgotten(tx, one)).toBe(false);
    // The name stays with the decision. Where somebody lives can't be asked for any more.
    expect(await checkedId(tx, counts.userId)).toMatchObject({ name: "TEST PERSON", sessionId: counts.session });
    expect(await checkedId(tx, over.userId)).toMatchObject({ name: "TEST PERSON", sessionId: null });
  }));

  it("that were deleted before are written down, and one that can't be yet is tried again", () => undone(async (tx) => {
    const [before, busy, over] = [await check(tx, "before", { status: "REFUNDED" }), await check(tx, "busy", { status: "REFUNDED" }), await check(tx, "over", { status: "REFUNDED" })];
    await expect(forgetOldIds(Date.now() + 20_000)).rejects.toThrow(/400/);
    expect([await isForgotten(tx, before), await isForgotten(tx, busy), await isForgotten(tx, over)]).toEqual([true, false, true]);
  }));
});
