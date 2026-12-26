import { inTransaction } from "../core/db";
import { notFound } from "../core/errors";

/**
 * What a buyer wants to remember about a home they were invited to, also after the end. Nobody else ever gets it, neither
 * the seller nor an admin: only received.ts and compare.ts read the column. `over` are the notes that whoever types has
 * seen, "" for none. One that is none of them was written on another device, and stays. Answers with the note as it is now.
 */
export async function noteHome(buyerId: string, inviteId: string, { note, over }: { note: string | null; over: string[] }): Promise<{ note: string | null }> {
  return inTransaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ note: string | null }[]>`
      SELECT invite."buyerNote" AS note FROM public."Invite" invite JOIN public."BuyerProfile" profile ON profile.id = invite."buyerProfileId"
      WHERE invite.id = ${inviteId} AND profile."userId" = ${buyerId}::uuid FOR NO KEY UPDATE OF invite`;
    if (!row) throw notFound();
    if (!over.includes(row.note ?? "")) return row;
    await tx.$executeRaw`UPDATE public."Invite" SET "buyerNote" = ${note} WHERE id = ${inviteId}`;
    return { note };
  });
}
