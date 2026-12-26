import type { Person } from "../lib/person";
import { avatarColorIndex } from "../lib/avatar-variant";
import { publicNamePreview } from "../lib/public-identity";
import { publicIdentityCode } from "./public-identity";

/** Nobody can have an address there. Such an account was made to show the site, and says so wherever somebody meets it. */
const isDemo = (email: string) => /@example\.(?:com|net|org)$/i.test(email);

/** The only way a person is shown to somebody else, so name and colour are the same everywhere. */
export function publicPerson(user: { avatarVariant: string | null; email: string; id: string; name: string | null }): Person {
  return {
    code: publicIdentityCode(user.id),
    color: avatarColorIndex(user.avatarVariant, user.id),
    name: isDemo(user.email) ? "Demo account" : publicNamePreview(user.name ?? "") ?? "Member",
  };
}

/** What a query has to read for publicPerson(). */
export const personSelect = { avatarVariant: true, email: true, id: true, name: true } as const;
