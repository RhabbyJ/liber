import { inTransaction } from "../core/db";
import { repeat, type Job } from "../jobs/job";
import { eraseClosed } from "./erase";

const BATCH = 100;

/**
 * Sign-ups that nobody confirmed for a month. The address may be somebody else's, who never asked us to keep it and could
 * not move an account to it. One stays when somebody was ever inside, when an admin has decided about it, or when it has a
 * profile or a home, to which every file belongs.
 */
const forgetUnconfirmed = (deadline: number) => repeat(deadline, BATCH, () => inTransaction(async (tx) => {
  const old = await tx.$queryRaw<{ id: string }[]>`
    SELECT account.id::text FROM auth.users account JOIN public."User" person ON person.id = account.id
    WHERE account.email_confirmed_at IS NULL AND account.last_sign_in_at IS NULL AND person."lastActiveAt" IS NULL
      AND person.status = 'ACTIVE' AND NOT 'ADMIN' = ANY (person.roles)
      AND greatest(account.created_at, account.updated_at, account.confirmation_sent_at, account.recovery_sent_at) < now() - interval '30 days'
      AND NOT EXISTS (SELECT 1 FROM public."BuyerProfile" WHERE "userId" = person.id)
      AND NOT EXISTS (SELECT 1 FROM public."SellerProperty" WHERE "ownerUserId" = person.id)
    ORDER BY account.created_at LIMIT ${BATCH}::integer FOR UPDATE OF account, person SKIP LOCKED`;
  const ids = old.map(({ id }) => id);
  await tx.$executeRaw`DELETE FROM public."User" WHERE id = ANY (${ids}::uuid[])`;
  return tx.$executeRaw`DELETE FROM auth.users WHERE id = ANY (${ids}::uuid[])`;
}));

export const jobs: Job[] = [
  { every: 24 * 60, name: "Forget sign-ups nobody confirmed", run: async ({ deadline }) => ({ removed: await forgetUnconfirmed(deadline) }) },
  { every: 24 * 60, name: "Delete closed accounts", run: async ({ deadline }) => ({ deleted: await eraseClosed(deadline) }), seconds: 50 },
];
