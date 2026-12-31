/** What somebody finds on each page, after "Log in to". The first line that fits counts. */
const PAGES: [page: RegExp, words: string][] = [
  [/^\/account\/identity/, "verify your ID"],
  [/^\/account/, "open your account"],
  [/^\/buyer\/badges/, "see your badges"],
  [/^\/buyer\/invites\/(?!compare)./, "see your invite"],
  [/^\/(buyer|seller)\/invites/, "see your invites"],
  [/^\/buyer\/profile/, "open your profile"],
  [/^\/buyers\/./, "see this buyer"],
  [/^\/messages\/./, "open your chat"],
  [/^\/messages/, "see your messages"],
  [/^\/negotiations\/./, "open the letter"],
  [/^\/negotiations/, "see your letters"],
  [/^\/notifications/, "see what's new"],
  [/^\/saved/, "see what you saved"],
  [/^\/seller\/invite\/./, "invite this buyer"],
  [/^\/seller\/properties\/new/, "add your home"],
  [/^\/seller\/properties\/./, "open your home"],
  [/^\/seller\/properties/, "see your homes"],
  [/^\/tours/, "see your tours"],
];

/** The title of the login. Most people come to it from a mail, and look for what they pressed there. Everybody may see the other pages. */
export function loginTitle(next: string | null) {
  const [, words] = PAGES.find(([page]) => page.test(next ?? "")) ?? [];
  return words ? `Log in to ${words}` : "Log in";
}
