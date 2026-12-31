import { MAIL_KINDS, mailWords, NOTICES, type MailKind, type NoticeData, type NoticeType } from "./catalogue";

/** Two people and a home that do not exist, to look at every wording: for the preview of the mails and for the tests. */
const SAMPLE = {
  answerBy: "Sat,\u00a0Dec\u00a026, 11:00\u00a0AM\u00a0PT", at: "2026-12-24T16:00:00.000Z", badge: "Verified funds", badgeId: "badge", before: 1_250_000, budget: 1_300_000, buyer: "Maya R.", buyerProfileId: "profile", checkId: "check",
  conversationId: "chat", count: 3, covers: 800_000, days: 14, decision: "2026-12-24T16:00:00.000Z", decisionId: "decision", documentId: "document", ends: 1_798_311_600_000, exchangeId: "letter", home: "118 Grove Ave", hours: 4,
  href: "/buyer/badges#funds", inviteId: "invite", label: "proof of funds", line: 7, list: "1 report and 2 documents", listed: true, name: "Up to $1.2M in Pasadena", negotiationId: "letter",
  missing: "", plan: "Plus", price: 1_195_000, profileId: "profile", propertyId: "home", query: "area=pasadena", reason: "The first page is missing.", replyBy: "Sat,\u00a0Dec\u00a026, 11:00\u00a0AM\u00a0PT", reportId: "report",
  revision: 1, searchId: "search", seen: "Nov\u00a024,\u00a02026", seller: "Nora E.", subscriptionId: "subscription", talking: true, times: 3, tourId: "tour", until: "Jan\u00a07,\u00a02027", version: 1, wants: null, watched: true, when: "Sat,\u00a0Dec\u00a026 at 11:00\u00a0AM\u00a0PT", who: "Nora E.",
};

/** What is said in other words when these are different. */
const OTHERWISE: { [T in NoticeType]?: Partial<NoticeData<T>>[] } = {
  BADGE_GRANTED: [{ wants: 950_000 }, { covers: null }],
  DEAL_ENDED: [{ who: null }],
  HOME_VERIFIED: [{ watched: false }],
  LOI_DECLINED: [{ counter: true }],
  LOI_EXPIRED: [{ counter: true }],
  LOI_EXPIRING: [{ counter: true }],
  LOI_RECEIVED: [{ counter: true, kind: "counter" }, { kind: "corrected" }, { counter: true, kind: "corrected" }, { kind: "again" }],
  LOI_WITHDRAWN: [{ counter: true }],
  PRICE_CHANGED: [{ before: 1_100_000 }, { before: null }],
  PROFILE_RESTORED: [{ listed: false }],
  PROFILE_UNFINISHED: [{ missing: "the kind of home and your highest price" }],
  SAVED_CHANGED: [{ budget: null }],
  SEARCH_ALERT: [{ count: 1 }, { query: "home=118&sort=changed" }, { count: 1, query: "home=118&sort=changed" }],
  TOUR_CANCELLED: [{ who: null }],
  TOUR_DECLINED: [{ times: 1 }],
  TOUR_MISSED: [{ times: 1 }],
  TOUR_PROPOSED: [{ times: 1 }],
};

/** Where a word means something else than everywhere else: a person's name and not that of a search, a moment as a number. */
const NAMED = { ID_CHECK_FAILED: { at: 1_798_128_000_000 }, NAME_CHANGED: { name: "Maya Rivera" }, PLAN_UNPAID: { at: 1_798_128_000_000 }, SAVED_CHANGED: { at: 1_798_128_000_000 } };

const samplesOf = (kind: MailKind): object[] => [{ ...SAMPLE, ...NAMED[kind as keyof typeof NAMED] }, ...(OTHERWISE[kind as NoticeType] ?? []).map((other) => ({ ...SAMPLE, ...other }))];

/** Every line of the bell, in all its wordings. */
export const LINES = (Object.keys(NOTICES) as NoticeType[]).flatMap((type) => {
  const { body, href, title } = NOTICES[type] as unknown as { body?: (data: object) => string; href: (data: object) => string; title: (data: object) => string };
  return samplesOf(type).map((data) => ({ body: body?.(data) ?? "", href: href(data), title: title(data), type }));
});

/** Every mail, in all its wordings. Some lines of the bell differ in what a mail does not say. */
export const MAILS = MAIL_KINDS.flatMap((kind) => {
  const wordings = new Map(samplesOf(kind).map((data) => mailWords(kind, data)).map((words) => [`${words.subject} ${words.text}`, words]));
  return [...wordings.values()].map((words, index) => ({ kind, name: index ? `${kind}.${index + 1}` : kind, ...words }));
});
