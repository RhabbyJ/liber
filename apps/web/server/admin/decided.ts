import { prisma } from "@liber/db";
import { firstName } from "../../lib/person";
import type { Tx } from "../core/db";
import { conflict } from "../core/errors";
import { publicPerson } from "../people";
import { accountName } from "./names";

type Decider = Parameters<typeof publicPerson>[0];

/**
 * What an admin was looking at, as one value that changes with everything a decision depends on.
 *
 * When it is no longer so, three things can have happened. Somebody else decided: the admin hears who. The thing itself
 * changed: they look at it again. Or it is their own decision that comes a second time, because a browser sends a
 * request again when its answer got lost: then they get the first answer once more, and nothing happens twice.
 */
export const stateOf = (...parts: (Date | number | string | null | undefined)[]) =>
  parts.map((part) => (part instanceof Date ? part.getTime() : part ?? "-")).join("~");

/** Its parts again. What was missing is "-". */
export const partsOf = (seen: string) => seen.split("~");

/** "Avery already approved this.", also to Avery herself when she wants something else in another tab. */
export function decidedAlready(what: string, by: Decider | null | undefined, actorId: string) {
  return conflict(by ? `${by.id === actorId ? "You" : firstName(publicPerson(by))} already ${what}.` : "Somebody else already decided this.");
}

/** What the page showed is no longer what is there, and no admin did it. */
export const changedMeanwhile = () => conflict("This changed after you opened it. Look at it again before you decide.");

/**
 * Nobody decides about themselves as long as there is another admin who can: not their own papers, home, access or
 * profile, and no report from or about them. Whom a report is `about` is no other admin who can.
 */
export async function isForOthers(adminId: string, personId: string, db: Pick<Tx, "user"> = prisma, about = personId) {
  return adminId === personId && await db.user.count({ where: { id: { notIn: [adminId, about] }, roles: { has: "ADMIN" }, status: "ACTIVE" } }) > 0;
}
export const ownCase = () => conflict("This is your own. Another admin decides it.");
export const suspendedAccount = () => conflict("This account is suspended. Restore it first.");

/**
 * Whose case it is: refuses what is an admin's own, and what waits together with a suspended account. That account stays
 * as it is until the decision is made. `always` is for what may be taken back from anybody at any time. Returns the name.
 */
export async function lockOwner(tx: Tx, actorId: string, userId: string, { always = false } = {}) {
  await tx.$queryRaw`SELECT 1 FROM public."User" WHERE id = ${userId}::uuid FOR SHARE`;
  const person = await tx.user.findUniqueOrThrow({ select: { email: true, name: true, status: true }, where: { id: userId } });
  if (await isForOthers(actorId, userId, tx)) throw ownCase();
  if (person.status !== "ACTIVE" && !always) throw suspendedAccount();
  return accountName(person);
}
