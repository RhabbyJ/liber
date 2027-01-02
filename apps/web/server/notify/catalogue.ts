import type { Prisma } from "@liber/db";

/** The switches in the account settings. Mail about signing in is sent by Supabase and cannot be turned off here. */
export type MailPreference = keyof Pick<
  Prisma.NotificationPreferenceUncheckedCreateInput,
  "emailAccount" | "emailAdmin" | "emailInvites" | "emailLetters" | "emailMessages" | "emailSearches" | "emailTours"
>;

type Words<Data> = string | ((data: Data) => string);

/** Mail may be read by others: it says what happened and until when, never who, where, how much or what was written. */
export type Mail<Data = never> = {
  /** Sent whatever the switches say, and always by itself: it is about the account itself. */
  always?: boolean;
  /** Not when a mail with the same words about the same page went out within a day. */
  daily?: boolean;
  preference: MailPreference;
  /** Before all others, or after them: a cancelled tour does not stand behind a thousand morning alerts. */
  rank?: "first" | "last";
  /** Only said when somebody reads the answers, see LIBER_SUPPORT_EMAIL. */
  replies?: string;
  /** Another way on, as a plain link under the button. */
  second?: { action: string; href: string };
  subject: Words<Data>;
  /** Only what the subject has not said yet, so often nothing. */
  text?: Words<Data>;
  /** Minutes to wait. Opening the notification in the meantime makes the mail unnecessary. */
  wait?: number;
};

export type Notice<Data> = {
  /** The words of its link. */
  action: string;
  /** Bare facts (a home, a time, a name) end without a period, sentences with one. Left out when the title says it all. */
  body?: (data: Data) => string;
  /** The page that shows it. Opening that page marks the notification read. */
  href: (data: Data) => string;
  mail?: Mail<Data>;
  /** What it is about: a person hears of one thing once, however often the code says it. */
  subject: (data: Data) => string;
  /** Names the person, the home or both: at the edge of the screen it is announced without its body. */
  title: (data: Data) => string;
};

const notice = <Data>(definition: Notice<Data>) => definition;

/** As lib/format.ts writes it, which cannot be imported: the walk through all of this reads the file in plain Node. */
const money = (value: number) => value.toLocaleString("en-US", { currency: "USD", maximumFractionDigits: 0, style: "currency" });
/** "Maya" from "Maya R.", as in lib/person.ts. */
const first = (name: string) => name.split(" ")[0]!;

// Times arrive in words, because what is written stays: `when` from dateTime(), an end from endTime(). Never how long there is.
type Invite = { buyer: string; conversationId: string; home: string; inviteId: string; seller: string };
type Tour = { conversationId: string; home: string; tourId: string; when: string; who: string };
/**
 * `counter`: what was sent or answered is a counter and not the letter itself. `exchangeId`: the first letter between the
 * two. A correction is a letter of its own, and all of them have one address, so that an open page knows its own news.
 */
type Letter = { conversationId: string; counter: boolean; exchangeId: string; home: string; negotiationId: string; revision: number; who: string };
/** What became of agreed terms. `line` is where the chat says it: what is taken back can be said again. */
type Outcome = Pick<Letter, "conversationId" | "exchangeId" | "home" | "negotiationId" | "who"> & { line: number };
type Hold = Pick<Invite, "conversationId" | "home"> & { answerBy: string | null; at: number };
type Home = { home: string; propertyId: string };
/** `href`: the badge's own row on the page of badges. */
type Badge = { badge: string; badgeId: string; href: string };
/** `at`: when it was so, because the same can happen again. `free`: what there is room for without a plan. */
type Plan = { at: number; free: string; monthly: string; plan: string; subscriptionId: string; until: string };

const invite = { preference: "emailInvites", wait: 2 } as const;
const tour = { preference: "emailTours", wait: 2 } as const;
const letter = { preference: "emailLetters", wait: 2 } as const;
const account = { preference: "emailAccount", wait: 2 } as const;

const chat = ({ conversationId }: Pick<Invite, "conversationId">) => `/messages/${conversationId}`;
const invited = ({ inviteId }: Pick<Invite, "inviteId">) => `/buyer/invites/${inviteId}`;
const terms = ({ exchangeId }: Pick<Letter, "exchangeId">) => `/negotiations/${exchangeId}`;
const itself = ({ href }: Pick<Badge, "href">) => href;
const plans = () => "/pricing";

const paper = ({ counter }: Pick<Letter, "counter">) => (counter ? "counter" : "letter of intent");
/** Nobody finds a profile that its buyer has paused or never published, hidden or not. */
const foundAgain = ({ listed }: { listed: boolean }) => (listed ? "Sellers can find you again." : "");
const restored = ({ cancelled }: { cancelled: boolean }) => `The invites and chats you had have ended, and new ones can begin.${cancelled ? " Your plan was canceled." : ""}`;
const reviewed = ({ money }: { money: boolean }) => `Thank you for telling us.${money ? " Never send money to someone you met here before you have seen the home and a contract is in place." : ""}`;
const ON_HOLD = "Invites and chats for this home are on hold until it is verified again.";
/** `query`: a search that is one home and nothing else, as LiberDoor keeps it for every home that is ready, reads like the home itself. */
const newBuyers = (count: number, query: string, search: string) => (/^home=[^&]+(&sort=changed)?$/.test(query)
  ? `${count === 1 ? "1 new buyer fits" : `${count} new buyers fit`} your home` : `${count === 1 ? "1 new buyer matches" : `${count} new buyers match`} ${search}`);

/** Everything LiberDoor tells people, in one place. Each entry is one line in the bell and, with `mail`, one e-mail. */
export const NOTICES = {
  // Invites
  INVITE_RECEIVED: notice<Invite & { replyBy: string }>({
    action: "View invite", body: ({ replyBy }) => `Reply by ${replyBy}`, href: invited,
    mail: { ...invite, subject: "A seller invited you to see their home", text: ({ replyBy }) => `Reply by ${replyBy}.` },
    subject: ({ inviteId }) => inviteId, title: ({ home, seller }) => `${seller} invited you to see ${home}`,
  }),
  INVITE_REMINDER: notice<Invite & { ends: number; hours: number; replyBy: string }>({
    action: "Reply", body: ({ home }) => home, href: invited,
    mail: { ...invite, subject: ({ replyBy }) => `Reply to an invite by ${replyBy}`, text: "After that it expires." },
    subject: ({ ends, hours, inviteId }) => `${inviteId}:${hours}:${ends}`, title: ({ replyBy, seller }) => `Reply to ${first(seller)} by ${replyBy}`,
  }),
  INVITE_ACCEPTED: notice<Invite>({
    action: "Open chat", body: () => "You can write to each other now.", href: chat,
    mail: { ...invite, subject: "A buyer accepted your invite", text: "You can write to each other on LiberDoor now." },
    subject: ({ inviteId }) => inviteId, title: ({ buyer, home }) => `${buyer} accepted your invite to ${home}`,
  }),
  INVITE_DECLINED: notice<Invite>({
    action: "Open chat", href: chat,
    mail: { ...invite, subject: "A buyer declined your invite" },
    subject: ({ inviteId }) => inviteId, title: ({ buyer, home }) => `${buyer} declined your invite to ${home}`,
  }),
  INVITE_EXPIRED: notice<Invite>({
    action: "Open chat", body: ({ home }) => home, href: chat,
    subject: ({ inviteId }) => inviteId, title: ({ buyer }) => `Your invite to ${buyer} expired`,
  }),
  INVITE_MISSED: notice<Invite>({
    action: "View invite", body: ({ seller }) => `You can still tell ${first(seller)} that you're interested.`, href: invited,
    subject: ({ inviteId }) => inviteId, title: ({ home }) => `The invite for ${home} expired`,
  }),
  INVITE_WITHDRAWN: notice<Invite>({
    action: "View invite", href: invited,
    subject: ({ inviteId }) => inviteId, title: ({ home, seller }) => `${seller} withdrew the invite for ${home}`,
  }),
  // The buyer pressed "I'm still interested" after an invite had ended without a yes. Once for each invite.
  STILL_INTERESTED: notice<Invite & { buyerProfileId: string; propertyId: string }>({
    action: "Invite again", body: ({ buyer }) => `You can invite ${first(buyer)} again.`,
    href: ({ buyerProfileId, propertyId }) => `/seller/invite/${buyerProfileId}?home=${propertyId}`,
    mail: { ...invite, subject: "A buyer is still interested in your home", text: "Your invite to them has ended. You can send a new one." },
    subject: ({ inviteId }) => inviteId, title: ({ buyer, home }) => `${buyer} is still interested in ${home}`,
  }),
  DEAL_ENDED: notice<Invite & { left?: boolean; who: string | null }>({
    action: "Open chat", href: chat,
    subject: ({ inviteId }) => inviteId, title: ({ home, left, who }) => (left ? `${who} closed their account, so the chat about ${home} has ended` : who ? `${who} ended the chat about ${home}` : `The chat about ${home} has ended`),
  }),
  // Neither says who is on hold, or why, and both read the same whatever the cause: see tellHolds() in server/messaging/jobs.ts. `at` is
  // when it was said, because a chat can be on hold twice. `answerBy`: when an open letter runs out, which a hold does not stop. The
  // mail about that is LETTER_HELD or LETTER_RESUMED.
  DEAL_HELD: notice<Hold>({
    action: "Open chat", body: ({ answerBy }) => (answerBy ? `The LOI still runs out ${answerBy}. We'll tell you when the chat goes on.` : "We'll tell you when it goes on."), href: chat,
    subject: ({ at, conversationId }) => `${conversationId}:${at}`, title: ({ home }) => `Your chat about ${home} is on hold`,
  }),
  DEAL_RESUMED: notice<Hold & { who: string }>({
    action: "Open chat", body: ({ answerBy, who }) => (answerBy ? `The LOI can be answered until ${answerBy}.` : `You can write to ${first(who)} again.`), href: chat,
    subject: ({ at, conversationId }) => `${conversationId}:${at}`, title: ({ home }) => `Your chat about ${home} goes on`,
  }),
  // Once in each silence: `since` is the last line of the reader's own.
  DEAL_SILENT: notice<Pick<Invite, "conversationId" | "home"> & { since: number; who: string }>({
    action: "Open chat", body: ({ home }) => home, href: chat,
    subject: ({ conversationId, since }) => `${conversationId}:${since}`, title: ({ who }) => `${who} is waiting for your answer`,
  }),
  HOME_GONE: notice<Invite>({
    action: "Open chat", href: chat,
    subject: ({ inviteId }) => inviteId, title: ({ home }) => `${home} is no longer available`,
  }),
  // `line` is where the chat says it. It waited for the seller to be done already, so its mail does not wait again.
  PRICE_CHANGED: notice<Invite & { before: number | null; line: number; price: number; talking: boolean }>({
    action: "See the new price", body: ({ before, price }) => `${money(price)}${before ? `, ${price < before ? "down" : "up"} from ${money(before)}` : ""}`,
    href: (data) => (data.talking ? chat(data) : invited(data)),
    mail: {
      ...invite, daily: true, subject: "New price for a home you were invited to",
      text: ({ before, price }) => (before ? `It went ${price < before ? "down" : "up"}.` : "Until now it had none."), wait: 0,
    },
    subject: ({ inviteId, line }) => `${inviteId}:${line}`, title: ({ home }) => `New price for ${home}`,
  }),

  // Tours. `times` is how many were suggested.
  TOUR_PROPOSED: notice<Omit<Tour, "when"> & { times: number }>({
    action: "See times", body: ({ times }) => (times === 1 ? "Does it suit you?" : "Pick one."), href: chat,
    mail: {
      ...tour, subject: ({ times }) => (times === 1 ? "A tour time was suggested to you" : "Tour times were suggested to you"),
      text: ({ times }) => `${times === 1 ? "Say whether it suits you" : "Pick the one that suits you"}, or suggest others.`,
    },
    subject: ({ tourId }) => tourId, title: ({ home, times, who }) => `${who} suggested ${times === 1 ? "a tour time" : "tour times"} for ${home}`,
  }),
  TOUR_CONFIRMED: notice<Tour>({
    action: "View tour", body: ({ when }) => when, href: chat,
    mail: { ...tour, subject: "Your tour is confirmed", text: ({ when }) => `${when}. The address is on LiberDoor.` },
    subject: ({ tourId }) => tourId, title: ({ home, who }) => `${who} confirmed your tour of ${home}`,
  }),
  TOUR_DECLINED: notice<Omit<Tour, "when"> & { times: number }>({
    action: "Open chat", body: ({ times }) => `Suggest ${times === 1 ? "another one" : "others"}.`, href: chat,
    mail: {
      ...tour, subject: ({ times }) => (times === 1 ? "The tour time you suggested doesn't fit" : "The tour times you suggested don't fit"),
      text: ({ times }) => `You can suggest ${times === 1 ? "another one" : "others"} on LiberDoor.`,
    },
    subject: ({ tourId }) => tourId, title: ({ home, times, who }) => `${who} can't make your tour ${times === 1 ? "time" : "times"} for ${home}`,
  }),
  // A day before the first of the suggested times. `when` is the first one that is still ahead, `times` how many are.
  TOUR_WAITING: notice<Omit<Tour, "who"> & { times: number }>({
    action: "See times", body: ({ times, when }) => (times === 1 ? when : `The first is ${when}.`), href: chat,
    mail: {
      ...tour, subject: ({ times }) => (times === 1 ? "A suggested tour time is waiting for your answer" : "Suggested tour times are waiting for your answer"),
      text: ({ times, when }) => `${times === 1 ? "It is" : "The first one is"} ${when}.`, wait: 0,
    },
    subject: ({ tourId }) => tourId, title: ({ home, times }) => (times === 1 ? `Does the tour time for ${home} suit you?` : `Pick a tour time for ${home}`),
  }),
  // Without a name when the tour ended together with its chat.
  TOUR_CANCELLED: notice<Omit<Tour, "who"> & { who: string | null }>({
    action: "Open chat", body: ({ when }) => when, href: chat,
    mail: { ...tour, rank: "first", subject: "Your tour was canceled", text: ({ when }) => `It was planned for ${when}.`, wait: 0 },
    subject: ({ tourId }) => tourId, title: ({ home, who }) => (who ? `${who} canceled your tour of ${home}` : `Your tour of ${home} was canceled`),
  }),
  // The tour stands, but nobody can write, and it may not take place. Who is on hold, and why, is not said. `at`: when it was so.
  TOUR_HELD: notice<Omit<Tour, "who"> & { at?: number }>({
    action: "View your tours", body: ({ when }) => `${when}. Don't count on it until the hold is lifted.`, href: () => "/tours",
    mail: { ...tour, rank: "first", subject: ({ when }) => `Your tour on ${when} is on hold`, text: "Don't count on it until the hold is lifted.", wait: 0 },
    subject: ({ at, tourId }) => `${tourId}:${at}`, title: ({ home }) => `Your tour of ${home} is on hold`,
  }),
  // Nobody has answered in time. `times` is how many were suggested.
  TOUR_MISSED: notice<Omit<Tour, "when"> & { times: number }>({
    action: "Open chat", body: ({ times, who }) => `You can suggest ${times === 1 ? "another one" : "others"} to ${first(who)}.`, href: chat,
    subject: ({ tourId }) => tourId, title: ({ home, times }) => `The tour ${times === 1 ? "time" : "times"} for ${home} ${times === 1 ? "has" : "have"} passed`,
  }),
  // `at`: it was on hold until then, and is on after all.
  TOUR_REMINDER: notice<Omit<Tour, "who"> & { at?: number }>({
    action: "View your tours", body: ({ when }) => when, href: () => "/tours",
    mail: { ...tour, subject: ({ when }) => `Your tour is on ${when}`, text: "The address is on LiberDoor. Say so there if you can't make it.", wait: 0 },
    subject: ({ at, tourId }) => (at ? `${tourId}:${at}` : tourId), title: ({ home }) => `Your tour of ${home} is coming up`,
  }),
  TOUR_DONE: notice<Omit<Tour, "when">>({
    action: "Open chat", body: ({ who }) => `Talk with ${first(who)} about what's next.`, href: chat,
    mail: { ...tour, rank: "last", subject: "How was your tour?", text: "You can talk about what's next in your chat.", wait: 60 },
    subject: ({ tourId }) => tourId, title: ({ home }) => `How was your tour of ${home}?`,
  }),

  // Letters of intent. "corrected": it replaces a version that nobody had answered. "again": the time to answer had run out.
  LOI_RECEIVED: notice<Letter & { answerBy: string; kind: "again" | "corrected" | "counter" | "letter" }>({
    action: "Open LOI", body: ({ answerBy }) => `Reply by ${answerBy}`, href: terms,
    mail: {
      ...letter,
      subject: ({ kind, ...data }) => (kind === "corrected" ? `A ${paper(data)} you received was corrected`
        : kind === "again" ? "A letter of intent was sent to you again"
          : `You received a ${data.counter ? "counter to a letter of intent" : "letter of intent"}`),
      text: ({ answerBy, kind }) =>
        `${kind === "corrected" ? "It replaces the one you had. " : kind === "again" ? "The terms are the same. " : ""}Reply by ${answerBy}.`,
    },
    subject: ({ negotiationId, revision }) => `${negotiationId}:${revision}`,
    title: ({ home, kind, who, ...data }) => (kind === "corrected" ? `${who} corrected their ${paper(data)} for ${home}`
      : kind === "again" ? `${who} proposes the same terms for ${home} again` : `${who} sent you a ${paper(data)} for ${home}`),
  }),
  LOI_EXPIRING: notice<Letter & { answerBy: string; hours: number }>({
    action: "Open LOI", body: ({ counter, home }) => `${counter ? "Counter" : "Letter of intent"} for ${home}`, href: terms,
    mail: { ...letter, subject: ({ answerBy, ...data }) => `Reply to a ${paper(data)} by ${answerBy}`, text: "After that it expires.", wait: 0 },
    subject: ({ hours, negotiationId, revision }) => `${negotiationId}:${revision}:${hours}`, title: ({ answerBy, who }) => `Reply to ${first(who)} by ${answerBy}`,
  }),
  LOI_AGREED: notice<Letter>({
    action: "Open LOI", body: () => "The terms are ready for contract preparation.", href: terms,
    mail: { ...letter, subject: "You both agree on the terms of a letter of intent", text: "This is not a contract. You can download the terms on LiberDoor." },
    subject: ({ negotiationId }) => negotiationId, title: ({ home, who }) => `${who} agreed to your terms for ${home}`,
  }),
  LOI_DECLINED: notice<Letter>({
    action: "Open LOI", href: terms, mail: { ...letter, subject: (data) => `Your ${paper(data)} was declined` },
    subject: ({ negotiationId }) => negotiationId, title: ({ home, who, ...data }) => `${who} declined your ${paper(data)} for ${home}`,
  }),
  LOI_WITHDRAWN: notice<Letter>({
    action: "Open LOI", href: terms,
    subject: ({ negotiationId }) => negotiationId, title: ({ home, who, ...data }) => `${who} withdrew their ${paper(data)} for ${home}`,
  }),
  // `held`: the chat is on hold, so nobody can submit anything yet.
  LOI_EXPIRED: notice<Omit<Letter, "who"> & { held: boolean }>({
    action: "Open LOI", body: ({ held }) => (held ? "Once the hold is lifted, the same terms can be submitted again." : "The same terms can be submitted again."), href: terms,
    subject: ({ negotiationId, revision }) => `${negotiationId}:${revision}`, title: ({ home, ...data }) => `The ${paper(data)} for ${home} expired`,
  }),

  // What becomes of terms both agreed on is said by one of the two, never checked, and can be corrected. `selling`: whether the reader sells.
  LOI_CONTRACT: notice<Outcome & { selling: boolean }>({
    action: "Open LOI", body: () => "If that isn't right, you can correct it.", href: terms,
    subject: ({ line, negotiationId }) => `${negotiationId}:${line}`, title: ({ home, who }) => `${who} says there is a contract for ${home}`,
  }),
  LOI_SALE_CLOSED: notice<Outcome & { selling: boolean }>({
    action: "Open LOI", body: ({ selling }) => (selling ? "Confirm it, and the home moves to your archive as sold." : "Congratulations on your new home."), href: terms,
    subject: ({ line, negotiationId }) => `${negotiationId}:${line}`, title: ({ home, who }) => `${who} says the sale of ${home} has closed`,
  }),
  LOI_FELL_THROUGH: notice<Outcome & { selling: boolean }>({
    action: "Open LOI", body: ({ selling, who }) => (selling ? `Your home is still here. ${first(who)} can start a new LOI.` : "You can start a new LOI."), href: terms,
    mail: { ...letter, subject: "A sale you agreed terms on fell through", text: "Your chat is still open. You can say so if that isn't right." },
    subject: ({ line, negotiationId }) => `${negotiationId}:${line}`, title: ({ home, who }) => `${who} says the sale of ${home} fell through`,
  }),
  /** `was`: what was taken back. */
  LOI_CORRECTED_OUTCOME: notice<Outcome & { was: string }>({
    action: "Open LOI", body: ({ was }) => (was === "fell" ? "It did not fall through." : was === "sold" ? "It has not closed yet." : "There is no contract yet."), href: terms,
    subject: ({ line, negotiationId }) => `${negotiationId}:${line}`, title: ({ home, who }) => `${who} corrected where the sale of ${home} stands`,
  }),
  LOI_SELLER_NAMED: notice<Outcome>({
    action: "Open LOI", body: () => "It's in the PDF now. Download it again for whoever prepares the contract.", href: terms,
    subject: ({ line, negotiationId }) => `${negotiationId}:${line}`, title: ({ home, who }) => `${who} added the seller's contact for ${home}`,
  }),
  // Nobody has said anything for a while. Asked at most four times in the life of a letter: `round` counts them, 3 and 4 are about the closing.
  LOI_CHECK_IN: notice<Pick<Outcome, "conversationId" | "exchangeId" | "home" | "negotiationId"> & { round: number }>({
    action: "Say where it stands", body: ({ round }) => (round > 2 ? "Say so on the LOI, or that it fell through." : "Say on the LOI where it stands."), href: terms,
    mail: {
      ...letter, rank: "last", subject: ({ round }) => (round > 2 ? "Has your sale closed?" : "Do you have a contract yet?"),
      text: "Say where it stands on LiberDoor, so that both of you know.", wait: 0,
    },
    subject: ({ negotiationId, round }) => `${negotiationId}:${round}`, title: ({ home, round }) => (round > 2 ? `Has the sale of ${home} closed?` : `Is there a contract for ${home} yet?`),
  }),

  // Verification. A decision is part of the subject where a second one about the same thing says something else.
  DOCUMENT_REJECTED: notice<{ decision: string; documentId: string; href: string; label: string; reason: string }>({
    action: "Upload another", body: ({ reason }) => reason, href: itself,
    mail: { ...account, subject: "One of your documents wasn't approved", text: "The reason is on LiberDoor, where you can upload another." },
    subject: ({ decision, documentId }) => `${documentId}:${decision}`, title: ({ label }) => `Your ${label} wasn't approved`,
  }),
  /** `wants`: their highest price, when the paper is not enough for it. Then no seller sees the badge. */
  BADGE_GRANTED: notice<Badge & { covers: number | null; wants: number | null }>({
    action: "View verification", href: itself,
    body: ({ covers, wants }) => (!covers ? "" : !wants ? `For homes up to ${money(covers)}`
      : `It covers homes up to ${money(covers)}. You look for homes up to ${money(wants)}, so sellers don't see the badge yet.`),
    mail: { ...account, subject: "Your document was approved", text: ({ wants }) => (wants ? "One more step, and sellers see the badge." : "The badge is on your profile now.") },
    subject: ({ badgeId }) => badgeId, title: ({ badge, wants }) => (wants ? `${badge}: approved for part of your budget` : `${badge}: your badge is on your profile`),
  }),
  BADGE_EXPIRING: notice<Badge & { days: number; until: string }>({
    action: "Renew", body: () => "Renew it to keep it.", href: itself,
    mail: {
      ...account, rank: "last", subject: ({ until }) => `One of your badges expires on ${until}`, text: "Renew it to keep it on your profile.", wait: 0,
    },
    subject: ({ badgeId, days }) => `${badgeId}:${days}`, title: ({ badge, until }) => `${badge}: your badge expires on ${until}`,
  }),
  BADGE_ENDED: notice<Badge & { reason: string }>({
    action: "View verification", body: ({ reason }) => reason, href: itself,
    mail: { ...account, subject: "One of your badges has ended", text: "Sellers no longer see it on your profile. The reason is on LiberDoor." },
    subject: ({ badgeId }) => badgeId, title: ({ badge }) => `${badge}: your badge has ended`,
  }),
  // Stripe checks IDs. Why one did not work is only said on its page.
  // Paid an hour ago and left. A day after that a mail says so once more: ID_CHECK_WAITS.
  ID_CHECK_PAID: notice<{ checkId: string }>({
    action: "Show my ID", body: () => "It's paid already. You only show your ID and take a selfie.", href: () => "/account/identity",
    subject: ({ checkId }) => checkId, title: () => "Your ID check waits for you",
  }),
  ID_VERIFIED: notice<{ checkId: string }>({
    action: "Continue", href: () => "/account/identity", mail: { ...account, subject: "Your ID is verified" }, subject: ({ checkId }) => checkId, title: () => "Your ID is verified",
  }),
  ID_CHECK_FAILED: notice<{ at: number; checkId: string }>({
    action: "See why", body: () => "You can go on without paying again.", href: () => "/account/identity",
    mail: { ...account, subject: "Your ID isn't verified yet", text: "Something didn't work out. You can go on without paying again." },
    subject: ({ at, checkId }) => `${checkId}:${at}`, title: () => "Your ID isn't verified yet",
  }),
  ID_OTHER_NAME: notice<{ at: number; checkId: string }>({
    action: "See both names", body: () => "Your account and your ID show different names. You don't pay again.", href: () => "/account/identity",
    mail: { ...account, subject: "One more step for your ID check", text: "Your ID is fine, but it shows another name than your account. You don't pay again." },
    subject: ({ at, checkId }) => `${checkId}:${at}`, title: () => "Your ID is fine, but the name is different",
  }),
  ID_CHECK_REFUNDED: notice<{ checkId: string }>({
    action: "See ID check", body: () => "It no longer counts. You can begin a new one anytime.", href: () => "/account/identity",
    mail: { ...account, subject: "Your ID check was refunded", text: "It no longer counts. You can begin a new one on LiberDoor anytime." },
    subject: ({ checkId }) => checkId, title: () => "Your ID check was refunded",
  }),
  // It is charged again every month, so the first word about it says what, when, and how to stop it. People have to get that.
  PLAN_STARTED: notice<Plan>({
    action: "See your plan", body: ({ until }) => `It renews on ${until}. You can cancel it anytime.`, href: plans,
    mail: { ...account, always: true, subject: "Your LiberDoor plan has started", text: ({ monthly, until }) => `You pay ${monthly} again on ${until}, and every month until you cancel. You can cancel anytime: open Pricing and press "Manage plan".` },
    subject: ({ subscriptionId }) => subscriptionId, title: ({ plan }) => `Your ${plan} plan has started`,
  }),
  // It was changed, goes on after all, or is paid again.
  PLAN_CHANGED: notice<Plan>({
    action: "See your plan", body: ({ until }) => `It renews on ${until}. You can cancel it anytime.`, href: plans,
    mail: { ...account, subject: ({ until }) => `Your LiberDoor plan renews on ${until}`, text: "After that it renews every month until you cancel. You can change or cancel it on LiberDoor, under Pricing." },
    subject: ({ at, subscriptionId }) => `${subscriptionId}:${at}`, title: ({ plan }) => `Your plan is ${plan}`,
  }),
  PLAN_ENDING: notice<Plan>({
    action: "See your plan", body: ({ free }) => `Until then nothing changes. After that Free has room for ${free}.`, href: plans,
    mail: { ...account, subject: ({ until }) => `Your LiberDoor plan ends on ${until}`, text: "Until then nothing changes, and you won't be charged again." },
    subject: ({ at, subscriptionId }) => `${subscriptionId}:${at}`, title: ({ plan, until }) => `Your ${plan} plan ends on ${until}`,
  }),
  PLAN_UNPAID: notice<Plan>({
    action: "Update card", body: ({ until }) => `Update your card by ${until} to keep it.`, href: plans,
    mail: { ...account, subject: "Your LiberDoor payment failed", text: ({ until }) => `Update your card by ${until} to keep your plan.` },
    subject: ({ at, subscriptionId }) => `${subscriptionId}:${at}`, title: ({ plan }) => `Your payment for ${plan} failed`,
  }),
  PLAN_ENDED: notice<Plan>({
    action: "See plans", body: ({ free }) => `Your homes and chats stay as they are. Free has room for ${free}.`, href: plans,
    mail: { ...account, subject: "Your LiberDoor plan has ended", text: "You won't be charged again. Your homes and chats stay as they are." },
    subject: ({ subscriptionId }) => subscriptionId, title: ({ plan }) => `Your ${plan} plan has ended`,
  }),
  // No promise that invites can go out: the seller's own account may still be in review.
  // `fits`: how many buyers do so now, when that is known. `watched`: a saved search tells the owner about new ones from now on.
  HOME_VERIFIED: notice<Home & { decisionId: string; fits?: number; version: number; watched: boolean }>({
    action: "Find buyers",
    body: ({ fits, watched }) => [fits && `${fits === 1 ? "1 buyer fits" : `${fits} buyers fit`} it now.`, watched && `We'll tell you ${fits ? "about new ones" : "when new buyers fit it"}.`].filter(Boolean).join(" "),
    href: ({ propertyId }) => `/?home=${propertyId}`, mail: { ...account, subject: "Your home is verified" },
    subject: ({ decisionId, propertyId, version }) => `${propertyId}:${version}:${decisionId}`, title: ({ home }) => `${home} is verified`,
  }),
  // The seller's ID is checked, and it does not settle whose home this is.
  HOME_NEEDS_PAPER: notice<Home & { version: number }>({
    action: "Add the paper", body: () => "We could not match the records for this address. A tax bill or deed settles it.", href: ({ propertyId }) => `/seller/properties/${propertyId}/edit#ownership`,
    mail: { ...account, subject: "Your home needs one paper", text: "We could not match the records for its address. A tax bill or deed settles it." },
    subject: ({ propertyId, version }) => `${propertyId}:${version}`, title: ({ home }) => `${home} needs one paper`,
  }),
  HOME_REJECTED: notice<Home & { decisionId: string; reason: string }>({
    action: "Open home", body: ({ reason }) => reason, href: ({ propertyId }) => `/seller/properties/${propertyId}/edit`,
    mail: { ...account, subject: "Your home isn't verified yet", text: "We could not verify it with the papers you sent. The reason is on LiberDoor." },
    subject: ({ decisionId, propertyId }) => `${propertyId}:${decisionId}`, title: ({ home }) => `${home} isn't verified yet`,
  }),
  // A home that was verified before. Says the rule and not what there is: many homes have no invite yet.
  HOME_UNVERIFIED: notice<Home & { decisionId: string; reason: string }>({
    action: "Open home", body: ({ reason }) => `${reason} ${ON_HOLD}`,
    href: ({ propertyId }) => `/seller/properties/${propertyId}/edit`,
    mail: { ...account, subject: "Your home is no longer verified", text: `${ON_HOLD} The reason is on LiberDoor.` },
    subject: ({ decisionId, propertyId }) => `${propertyId}:${decisionId}`, title: ({ home }) => `${home} is no longer verified`,
  }),

  // Accounts. `decision` is the time of the decision, so a second one is told again.
  SELLER_APPROVED: notice<{ decision: string }>({
    action: "Find buyers", body: () => "You can see every buyer's full profile now.", href: () => "/",
    mail: { ...account, subject: "Your seller account is approved", text: "You can see every buyer's full profile now." },
    subject: ({ decision }) => decision, title: () => "Your seller account is approved",
  }),
  SELLER_REJECTED: notice<{ decision: string; reason: string }>({
    action: "Open account", body: ({ reason }) => reason, href: () => "/account",
    mail: { ...account, subject: "Your seller account wasn't approved", text: "The reason is on LiberDoor." },
    subject: ({ decision }) => decision, title: () => "Your seller account wasn't approved",
  }),
  SELLER_SUSPENDED: notice<{ decision: string; reason: string }>({
    action: "Open account", body: ({ reason }) => reason, href: () => "/account",
    mail: { ...account, always: true, subject: "Your seller account is on hold", text: "The reason is on LiberDoor.", wait: 0 },
    subject: ({ decision }) => decision, title: () => "Your seller account is on hold",
  }),
  PROFILE_HIDDEN: notice<{ decision: string; reason: string }>({
    action: "Open profile", body: ({ reason }) => reason, href: () => "/buyer/profile",
    mail: { ...account, always: true, subject: "Your buyer profile is hidden", text: "Sellers can't see it right now. The reason is on LiberDoor.", wait: 0 },
    subject: ({ decision }) => decision, title: () => "Your buyer profile is hidden",
  }),
  PROFILE_RESTORED: notice<{ decision: string; listed: boolean }>({
    action: "Open profile", body: foundAgain, href: () => "/buyer/profile",
    mail: { ...account, always: true, subject: "Your buyer profile is no longer hidden", text: foundAgain },
    subject: ({ decision }) => decision, title: () => "Your buyer profile is no longer hidden",
  }),
  // Asked after a month without a visit. Only the mail finds them away: whoever reads the line in the bell is back already. So it
  // goes out whatever the switches say, and nobody is paused without having been told. When it could not go out, the next one names
  // another day.
  PROFILE_AWAY: notice<{ profileId: string; seen: string; until: string }>({
    action: "Open profile", body: () => "If not, pause your profile, and sellers stop inviting you.", href: () => "/buyer/profile",
    mail: {
      ...account, always: true, rank: "last", subject: "Are you still looking for a home?",
      text: ({ seen, until }) => `You were last on LiberDoor on ${seen}. If you don't come back by ${until}, sellers can no longer find you.`, wait: 0,
    },
    subject: ({ profileId, until }) => `${profileId}:${until}`, title: () => "Are you still looking for a home?",
  }),
  PROFILE_PAUSED: notice<{ profileId: string; seen: string }>({
    action: "Open profile", body: ({ seen }) => `You were last here on ${seen}. One press, and sellers can find you again.`, href: () => "/buyer/profile",
    mail: {
      ...account, always: true, rank: "last", subject: "Your profile is paused",
      text: ({ seen }) => `You were last on LiberDoor on ${seen}. If you're still looking, one press brings your profile back.`, wait: 0,
    },
    subject: ({ profileId, seen }) => `${profileId}:${seen}`, title: () => "Your profile is paused",
  }),
  // Begun a day ago and left. `missing` is empty when it could be published as it is.
  PROFILE_UNFINISHED: notice<{ missing: string; profileId: string }>({
    action: "Open profile", body: ({ missing }) => (missing ? `Still missing: ${missing}.` : "Everything needed is there. Publish it when you're ready."), href: () => "/buyer/profile",
    mail: { ...account, rank: "last", subject: "Your profile isn't published yet", text: "Your answers are saved. Sellers can find you as soon as you publish it.", wait: 0 },
    subject: ({ profileId }) => profileId, title: () => "Your profile isn't published yet",
  }),
  // Two weeks without an invite. Once, with the one thing most likely to change that. `views`: how many sellers have opened the profile.
  PROFILE_QUIET: notice<{ profileId: string; tip: string; views: number }>({
    action: "Open profile", body: ({ tip }) => tip, href: () => "/buyer/profile",
    subject: ({ profileId }) => profileId,
    title: ({ views }) => (!views ? "No seller has opened your profile yet" : views === 1 ? "1 seller has opened your profile so far" : `${views} sellers have opened your profile so far`),
  }),
  // LiberDoor has closed the last place they look in, and with it the profile has left the search. `gone` names what was closed.
  PROFILE_OFFLINE: notice<{ gone: string; profileId: string; published: number }>({
    action: "Open profile", body: ({ gone }) => (gone ? `LiberDoor no longer covers ${gone}. Choose another place and publish again.` : "Publish your profile again to be found."), href: () => "/buyer/profile",
    mail: {
      ...account, always: true, subject: "Sellers can't find your profile anymore",
      text: ({ gone }) => (gone ? "LiberDoor no longer covers where you're looking. Choose another place and publish your profile again." : "Publish it again on LiberDoor to be found."), wait: 0,
    },
    subject: ({ profileId, published }) => `${profileId}:${published}`, title: () => "Sellers can't find you right now",
  }),
  // `cancelled`: their plan, because nobody pays for one while they can't log in.
  ACCOUNT_RESTORED: notice<{ cancelled: boolean; decision: string }>({
    action: "Open account", body: restored, href: () => "/account",
    mail: { ...account, always: true, subject: "Your LiberDoor account is active again", text: (data) => `You can log in again. ${restored(data)}`, wait: 0 },
    subject: ({ decision }) => decision, title: () => "Your account is active again",
  }),
  NAME_CHANGED: notice<{ decision: string; name: string }>({
    action: "Open account", body: () => "Papers you send us have to show this name.", href: () => "/account",
    mail: { ...account, always: true, subject: "We changed the name on your account", text: "The new one is on LiberDoor. Papers you send us have to show it." },
    subject: ({ decision }) => decision, title: ({ name }) => `We changed your name to ${name}`,
  }),
  ADMIN_ADDED: notice<{ decision: string }>({
    action: "Open the list", body: () => "You decide about homes, documents, people and reports.", href: () => "/admin",
    mail: { ...account, always: true, subject: "You're an admin on LiberDoor now", text: "You decide about homes, documents, people and reports." },
    subject: ({ decision }) => decision, title: () => "You're an admin now",
  }),
  // Both are always sent at once: if it was somebody else, this is how they hear of it.
  ADMIN_CODE_ADDED: notice<{ decision: string }>({
    action: "Open the list", body: () => "The admin pages ask for it with every login.", href: () => "/admin",
    mail: { ...account, always: true, subject: "Your login code is set up", text: "From now on the admin pages also ask for a code from your phone. Wasn't that you? Change your password and tell another admin at once.", wait: 0 },
    subject: ({ decision }) => decision, title: () => "Your login code is set up",
  }),
  ADMIN_CODE_RESET: notice<{ decision: string }>({
    action: "Set it up", body: () => "You set up a new one before you can open the admin pages again.", href: () => "/admin",
    mail: { ...account, always: true, subject: "Your login code was reset", text: "Another admin has reset it, and you set up a new one with your next login. Wasn't that what you wanted? Change your password and tell another admin.", wait: 0 },
    subject: ({ decision }) => decision, title: () => "Your login code was reset",
  }),
  // Never says that somebody reported it.
  MESSAGE_REMOVED: notice<{ conversationId: string; decision: string; home: string; reason: string }>({
    action: "Open chat", body: ({ home, reason }) => `${home}. ${reason}`, href: chat,
    mail: { ...account, subject: "We removed a message you wrote", text: "The reason is on LiberDoor." },
    subject: ({ conversationId, decision }) => `${conversationId}:${decision}`, title: () => "We removed a message you wrote",
  }),
  // Somebody may be in danger or about to lose money, so it doesn't wait for ADMIN_DAILY.
  ADMIN_REPORT: notice<{ category: string; reportId: string }>({
    action: "Open report", body: ({ category }) => category, href: ({ reportId }) => `/admin/reports/${reportId}`,
    mail: { preference: "emailAdmin", rank: "first", subject: "An urgent report is waiting on LiberDoor", text: "Nobody has decided about it yet.", wait: 0 },
    subject: ({ reportId }) => reportId, title: () => "An urgent report is waiting",
  }),
  // Not in the chat it came from: opening that would say who reported whom. `money`: they were asked for some, or suspect a scam.
  REPORT_RESOLVED: notice<{ money: boolean; reportId: string }>({
    action: "See notifications", body: reviewed, href: () => "/notifications", mail: { ...account, subject: "Your report was reviewed", text: reviewed },
    subject: ({ reportId }) => reportId, title: () => "Your report was reviewed",
  }),

  // Saved searches. `at` is when LiberDoor looked for new buyers, `count` how many came since the seller last opened the search.
  SEARCH_ALERT: notice<{ at: string; count: number; name: string; query: string; searchId: string }>({
    action: "See buyers", body: ({ name }) => name, href: ({ query }) => (query ? `/?${query}` : "/"),
    mail: { preference: "emailSearches", rank: "last", subject: ({ count, query }) => newBuyers(count, query, "your saved search"), wait: 2 },
    subject: ({ at, searchId }) => `${searchId}:${at}`, title: ({ count, query }) => newBuyers(count, query, "your search"),
  }),
  // A saved buyer wants something else, or is back. `at` is when that was, `budget` the new highest price when it is another one.
  SAVED_CHANGED: notice<{ at: number; budget: number | null; buyer: string; buyerProfileId: string }>({
    action: "See what's new", body: ({ budget }) => (budget ? `Now up to ${money(budget)}` : "They changed what they look for, or came back."),
    href: ({ buyerProfileId }) => `/buyers/${buyerProfileId}`,
    mail: { preference: "emailSearches", rank: "last", subject: "News about a buyer you saved", wait: 0 },
    subject: ({ at, buyerProfileId }) => `${buyerProfileId}:${at}`, title: ({ buyer }) => `News from ${buyer}, whom you saved`,
  }),
};

export type NoticeType = keyof typeof NOTICES;
export type NoticeData<T extends NoticeType> = Parameters<(typeof NOTICES)[T]["subject"]>[0];

/** What asks for an answer in a chat, or says whether one can be given. Nothing of it is left when the chat has ended. */
const TO_ANSWER: readonly NoticeType[] = [
  "DEAL_HELD", "DEAL_RESUMED", "DEAL_SILENT", "INVITE_RECEIVED", "INVITE_REMINDER", "LOI_CHECK_IN", "LOI_EXPIRING", "LOI_RECEIVED", "PRICE_CHANGED", "TOUR_DECLINED", "TOUR_MISSED", "TOUR_PROPOSED", "TOUR_WAITING",
];
const LETTER: readonly NoticeType[] = ["LOI_EXPIRING", "LOI_RECEIVED"];
const OUTCOME: readonly NoticeType[] = ["LOI_CHECK_IN", "LOI_CONTRACT", "LOI_CORRECTED_OUTCOME", "LOI_FELL_THROUGH", "LOI_SALE_CLOSED"];
const HOME: readonly NoticeType[] = ["HOME_NEEDS_PAPER", "HOME_REJECTED", "HOME_UNVERIFIED", "HOME_VERIFIED"];
const ID: readonly NoticeType[] = ["ID_CHECK_FAILED", "ID_CHECK_PAID", "ID_CHECK_REFUNDED", "ID_OTHER_NAME"];
const PLAN: readonly NoticeType[] = ["PLAN_CHANGED", "PLAN_ENDED", "PLAN_ENDING", "PLAN_STARTED", "PLAN_UNPAID"];
const PROFILE: readonly NoticeType[] = ["PROFILE_HIDDEN", "PROFILE_RESTORED"];
const SELLER: readonly NoticeType[] = ["SELLER_APPROVED", "SELLER_REJECTED", "SELLER_SUSPENDED"];

/**
 * The bell says how things stand, not how they went: a new line takes the place of these older ones about the same chat,
 * home, badge or saved search that nobody has read yet, and of their mail.
 */
export const REPLACES: Partial<Record<NoticeType, readonly NoticeType[]>> = {
  BADGE_ENDED: ["BADGE_EXPIRING", "BADGE_GRANTED"],
  BADGE_EXPIRING: ["BADGE_EXPIRING", "BADGE_GRANTED"],
  BADGE_GRANTED: ["BADGE_ENDED", "BADGE_EXPIRING", "DOCUMENT_REJECTED"],
  DEAL_ENDED: TO_ANSWER,
  DEAL_HELD: ["DEAL_HELD", "DEAL_RESUMED", "DEAL_SILENT"],
  DEAL_RESUMED: ["DEAL_HELD", "DEAL_RESUMED"],
  DEAL_SILENT: ["DEAL_SILENT"],
  DOCUMENT_REJECTED: ["DOCUMENT_REJECTED"],
  HOME_GONE: TO_ANSWER,
  HOME_REJECTED: HOME,
  HOME_UNVERIFIED: HOME,
  HOME_VERIFIED: HOME,
  ID_CHECK_FAILED: ID,
  ID_CHECK_REFUNDED: [...ID, "ID_VERIFIED"],
  ID_OTHER_NAME: ID,
  ID_VERIFIED: ID,
  INVITE_MISSED: TO_ANSWER,
  INVITE_REMINDER: ["INVITE_RECEIVED", "INVITE_REMINDER"],
  INVITE_WITHDRAWN: TO_ANSWER,
  LOI_AGREED: LETTER,
  LOI_CHECK_IN: ["LOI_CHECK_IN"],
  LOI_CONTRACT: OUTCOME,
  LOI_CORRECTED_OUTCOME: OUTCOME,
  LOI_DECLINED: LETTER,
  LOI_EXPIRED: LETTER,
  LOI_EXPIRING: LETTER,
  LOI_FELL_THROUGH: OUTCOME,
  LOI_RECEIVED: [...LETTER, "LOI_DECLINED", "LOI_EXPIRED", "LOI_FELL_THROUGH", "LOI_WITHDRAWN"],
  LOI_SALE_CLOSED: OUTCOME,
  LOI_SELLER_NAMED: ["LOI_SELLER_NAMED"],
  LOI_WITHDRAWN: LETTER,
  NAME_CHANGED: ["NAME_CHANGED"],
  PLAN_CHANGED: PLAN,
  PLAN_ENDED: PLAN,
  PLAN_ENDING: PLAN,
  PLAN_STARTED: PLAN,
  PLAN_UNPAID: PLAN,
  PRICE_CHANGED: ["PRICE_CHANGED"],
  PROFILE_AWAY: ["PROFILE_AWAY"],
  PROFILE_HIDDEN: PROFILE,
  PROFILE_OFFLINE: ["PROFILE_AWAY", "PROFILE_OFFLINE", "PROFILE_PAUSED", "PROFILE_QUIET"],
  PROFILE_PAUSED: ["PROFILE_AWAY", "PROFILE_QUIET"],
  PROFILE_RESTORED: PROFILE,
  SAVED_CHANGED: ["SAVED_CHANGED"],
  SEARCH_ALERT: ["SEARCH_ALERT"],
  SELLER_APPROVED: SELLER,
  SELLER_REJECTED: SELLER,
  SELLER_SUSPENDED: SELLER,
  STILL_INTERESTED: ["INVITE_DECLINED", "INVITE_EXPIRED"],
  // New times can be open beside the tour that is called off or comes up. They still want an answer.
  TOUR_CANCELLED: ["TOUR_CONFIRMED", "TOUR_HELD", "TOUR_REMINDER"],
  TOUR_CONFIRMED: ["TOUR_CONFIRMED", "TOUR_DECLINED", "TOUR_HELD", "TOUR_MISSED", "TOUR_PROPOSED", "TOUR_REMINDER", "TOUR_WAITING"],
  TOUR_DECLINED: ["TOUR_DECLINED", "TOUR_MISSED", "TOUR_PROPOSED", "TOUR_WAITING"],
  TOUR_DONE: ["TOUR_CONFIRMED", "TOUR_HELD", "TOUR_REMINDER"],
  TOUR_HELD: ["TOUR_CONFIRMED", "TOUR_REMINDER"],
  TOUR_MISSED: ["TOUR_DECLINED", "TOUR_MISSED", "TOUR_PROPOSED", "TOUR_WAITING"],
  TOUR_PROPOSED: ["DEAL_SILENT", "TOUR_DECLINED", "TOUR_MISSED", "TOUR_PROPOSED", "TOUR_WAITING"],
  TOUR_REMINDER: ["TOUR_CONFIRMED", "TOUR_HELD"],
  TOUR_WAITING: ["TOUR_PROPOSED"],
};

/**
 * Mail without a line in the bell. Unread messages have their own badge in the navigation. `action` is its button; a
 * suspended person cannot open anything, so that mail has none.
 */
export const MAIL_ONLY = {
  ACCOUNT_CLOSED: {
    always: true, preference: "emailAccount", replies: "Reply to this email if it wasn't you, or if you want it back.",
    subject: "Your LiberDoor account is closed", text: ({ until }: { until: string }) => `Nobody finds you there anymore, and you can't log in. On ${until} we delete your data for good.`,
  },
  ACCOUNT_SUSPENDED: {
    always: true, preference: "emailAccount", replies: "Reply to this email if you think this is a mistake.",
    subject: "Your LiberDoor account is suspended", text: "You can't log in for now.",
  },
  ADMIN_DAILY: {
    action: "Open the list", preference: "emailAdmin", rank: "last", subject: "Decisions are waiting on LiberDoor", text: ({ list }: { list: string }) => `${list}.`,
  },
  // The bell says it with DEAL_HELD and DEAL_RESUMED. Whoever has a letter open there cannot wait until they look.
  LETTER_HELD: {
    action: "Open chat", preference: "emailLetters", subject: "A letter of intent is on hold",
    text: ({ answerBy }: { answerBy: string }) => `Nobody can answer it until the hold is lifted. It still runs out ${answerBy}.`,
  },
  LETTER_RESUMED: {
    action: "Open chat", preference: "emailLetters", subject: "A letter of intent is no longer on hold", text: ({ answerBy }: { answerBy: string }) => `It can be answered until ${answerBy}.`,
  },
  ID_CHECK_WAITS: {
    action: "Show my ID", preference: "emailAccount", rank: "last", subject: "Your ID check is paid and waits for you", text: "You only show your ID and take a selfie.",
  },
  // The bell says who ended it, or that the home is gone. For somebody who has terms open or agreed that cannot wait.
  LETTER_OVER: {
    action: "Open chat", preference: "emailLetters", subject: "The chat about a letter of intent has ended", text: "Its terms can't be answered or changed anymore.", wait: 2,
  },
  MESSAGE: {
    action: "Read message", preference: "emailMessages", subject: "You have an unread message on LiberDoor", text: "For your privacy the message itself is only on LiberDoor.", wait: 10,
  },
  PLAN_YEARLY: {
    action: "See your plan", always: true, preference: "emailAccount", subject: "Your LiberDoor plan renews every month",
    text: ({ monthly, plan }: { monthly: string; plan: string }) => `${plan} costs ${monthly} every month until you cancel. You can cancel anytime: open Pricing and press "Manage plan".`,
  },
  SIGNUP_AGAIN: {
    action: "Log in", always: true, preference: "emailAccount", rank: "first", second: { action: "Set a new password", href: "/forgot-password" },
    subject: "You already have a LiberDoor account", text: "Somebody tried to sign up with this address. If it wasn't you, there is nothing to do.",
  },
} as const satisfies Record<string, Mail & { action?: string }>;

export type MailKind = NoticeType | keyof typeof MAIL_ONLY;

/** The mail of a kind, with the words of its button. Undefined for what is only told in the bell. */
export function mailOf(kind: string): (Mail & { action?: string }) | undefined {
  if (Object.hasOwn(MAIL_ONLY, kind)) return MAIL_ONLY[kind as keyof typeof MAIL_ONLY];
  const notice = Object.hasOwn(NOTICES, kind) ? (NOTICES as Record<string, Notice<never>>)[kind] : undefined;
  return notice?.mail && { ...notice.mail, action: notice.action };
}

/** Every kind there is a mail for. */
export const MAIL_KINDS = [...Object.keys(NOTICES), ...Object.keys(MAIL_ONLY)].filter((kind) => mailOf(kind)) as MailKind[];

/** What a mail of this kind says about this one thing. */
export function mailWords(kind: MailKind, data: unknown) {
  const { subject, text = "" } = mailOf(kind)!;
  const [heading, more] = [subject, text].map((words) => (typeof words === "function" ? words(data as never) : words));
  return { subject: heading!, text: more! };
}
