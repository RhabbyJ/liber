import type { Person } from "../../lib/person";
import { DELETED_NAME, isDeleted, publicPerson } from "../people";

/**
 * How admins see people: by the whole name of the account, because they compare it with papers. Everybody else gets
 * publicPerson(). Somebody without a name yet is their e-mail address.
 */
export const accountName = ({ email, name }: { email: string; name: string | null }) => name?.trim() || (isDeleted(email) ? DELETED_NAME : email);

export type AccountPerson = Person & { href: string; id: string };

/** Somebody on a page of the admins, read with personSelect, and the way to everything about them. Never for any other page. */
export const accountPerson = (user: { avatarVariant: string | null; email: string; id: string; name: string | null }): AccountPerson =>
  ({ ...publicPerson(user), href: `/admin/people/${user.id}`, id: user.id, name: accountName(user) });
