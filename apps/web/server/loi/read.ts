import { prisma } from "@liber/db";
import { firstTerms, NO_OWN_COSTS, type LoiOwnCosts, type LoiRole, type LoiSeller, type LoiTerms } from "@liber/validators";
import { nameOf, openPoints, readLetter, type LoiPart } from "../../components/loi/fields";
import { glanceAt, type Glance } from "../../components/loi/glance";
import { changesOf, proposalOf } from "../../components/loi/proposal";
import { differenceOf, sumsOf, type Sums } from "../../components/loi/sums";
import type { LetterState } from "../../components/loi/types";
import type { BuyerBadge } from "../../lib/buyer-facts";
import type { DealState } from "../../lib/deal-text";
import type { HomeFacts } from "../../lib/home-facts";
import { firstName, type Person } from "../../lib/person";
import { areaBySlug } from "../areas/catalogue";
import { areasOfHomes } from "../areas/home-areas";
import { dealState, findMyDeal, type MyDeal } from "../deals/deals";
import { homeSelect } from "../homes/facts";
import { homeFor } from "../invites/home";
import { personSelect, publicPerson } from "../people";
import { continued, draftSelect, type Draft } from "./draft";
import { hasEarlier } from "./earlier";
import { badgesFor, fundsOf, preApprovalOf, type Evidence, type Funds } from "./evidence";
import { letterCounts, pausesAmong } from "./letters";
import { moneyOf, ownCostsOf } from "./own-costs";
import { stateOf } from "./state";
import { answered, isCounter, threadOf, type Ending, type Thread, type Version } from "./thread";

/** One exchange as one of the two people may see it. All of this may go to their browser, and nothing else of a letter may. */
export type LetterView = {
  /** First names of the other buyers a seller has agreed on terms with for this home. Only while they could agree with one more. */
  agreedWith: string[];
  /** What LiberDoor has checked about the buyer, for the seller who reads their letter. */
  badges: BuyerBadge[];
  conversationId: string;
  deal: DealState;
  home: HomeFacts;
  /** The newest letter, and the version of it this person has seen: every action sends both along. */
  letterId: string;
  /** Every letter of the exchange. A notice may lead to an older one. */
  letterIds: string[];
  other: Person;
  /** How many LOIs a seller can hold against each other: those going on for this home. 0 for a buyer. */
  forHome: number;
  /** What this person expects to pay besides, whichever letter for this home it is. The other one never learns of it. */
  own: LoiOwnCosts;
  role: LoiRole;
  /** Who sells, for whoever prepares the agreement: see saveSeller(). */
  seller: LoiSeller | null;
  sequence: number;
  /** Null while the buyer is still writing the first one. */
  shown: ShownVersion | null;
  state: LetterState;
  /** The oldest first. */
  versions: VersionLine[];
  /** Null while this person cannot write a next version. */
  writing: Writing | null;
};

export type VersionLine = {
  by: "them" | "you";
  /** The lines it changed, in the words of a sentence. Null for a first letter. */
  changed: string[] | null;
  /** It answers the other person. Otherwise it is a letter that begins the exchange, or begins it again. */
  counter: boolean;
  deadline: string;
  ended: { at: string; how: Ending } | null;
  number: number;
  /** In dollars. */
  price: number;
  sentAt: string;
};
export type ShownVersion = VersionLine & {
  /** Whose version it is held against. */
  against: "them" | "you" | null;
  /** What it changes for this person against that one: "$4,000 more". Null when nothing, or nobody can tell. */
  difference: string | null;
  glance: Glance;
  /** What nobody has settled yet, in the words of a sentence. */
  open: string[];
  parts: LoiPart[];
  sums: Sums;
};

export type Writing = {
  /** The version it answers or corrects. Null for the first letter. */
  base: LoiTerms | null;
  /** What was written for an earlier version now stands on the newest one. */
  carried: boolean;
  /** How many lines are different already. */
  changes: number;
  /** They have sent letters about other homes, whose terms they can use again. */
  earlier: boolean;
  /** Only for a buyer: whether a letter with a loan can be submitted. */
  evidence: Evidence | null;
  /** Only for a buyer's first letter: what they can show when they pay in cash. */
  funds: Funds | null;
  /** Where the map puts the home. Null when nobody can tell. */
  inLosAngeles: boolean | null;
  terms: LoiTerms;
  /** The saved draft this continues, 0 for none. */
  version: number;
};

export async function readExchange(viewerId: string, letterId: string, number?: number): Promise<LetterView> {
  const thread = await threadOf(prisma, viewerId, { letterId });
  const { letter, role, versions } = thread;
  const otherId = role === "BUYER" ? letter.sellerUserId : letter.buyerUserId;
  const state = stateOf(letter, role);
  const [agreedWith, badges, deal, home, other, draft, counts, noted] = await Promise.all([
    role === "SELLER" && (state === "mine" || state === "expired") ? othersAgreed(viewerId, letter.propertyId) : [],
    role === "BUYER" ? [] : prisma.buyerBadge.findMany({ orderBy: { badgeType: "asc" }, select: { badgeType: true, coversBudget: true, expiresAt: true, isTest: true }, where: { buyerProfile: { userId: otherId }, status: "ACTIVE" } }),
    findMyDeal(prisma, viewerId, { conversationId: letter.conversationId }),
    prisma.sellerProperty.findUniqueOrThrow({ select: homeSelect, where: { id: letter.propertyId } }),
    prisma.user.findUniqueOrThrow({ select: personSelect, where: { id: otherId } }),
    prisma.loiDraft.findFirst({ orderBy: { updatedAt: "desc" }, select: draftSelect, where: { negotiation: { conversationId: letter.conversationId }, ownerUserId: viewerId } }),
    role === "BUYER" ? null : letterCounts(viewerId),
    ownCostsOf(viewerId, [letter.propertyId]),
  ]);
  const facts = homeFor(role, home, { shown: deal.homeShown, snapshot: letter.propertySnapshot, version: letter.propertyIdentityVersion });
  const mine = draft && continued(thread, draft);
  const newest = versions.at(-1);
  const shown = versions.find((version) => version.number === number) ?? newest;
  const person = publicPerson(other);
  const own = noted.get(letter.propertyId) ?? null;

  return {
    agreedWith, badges: badgesFor(shown?.terms, badges), conversationId: letter.conversationId, deal: dealState(deal), forHome: counts?.byHome.get(letter.propertyId)?.open ?? 0,
    home: facts, letterId: letter.id, letterIds: thread.letters.map(({ id }) => id), other: person,
    own: own ?? NO_OWN_COSTS, role, seller: letter.sellerContact as LoiSeller | null,
    sequence: letter.currentSequence, shown: shown ? shownVersion(thread, shown, own, firstName(person)) : null, state,
    versions: versions.map((version) => versionLine(thread, version)),
    writing: mayWrite(state, deal, role) ? await writingOf(viewerId, thread, facts, draft, mine) : null,
  };
}

async function othersAgreed(sellerId: string, propertyId: string) {
  const letters = await prisma.loiNegotiation.findMany({
    orderBy: { closedAt: "asc" }, select: { buyer: { select: personSelect }, conversationId: true }, where: { propertyId, sellerUserId: sellerId, status: "TERMS_ALIGNED" },
  });
  const pauses = await pausesAmong(letters.map(({ conversationId }) => conversationId));
  return letters.filter(({ conversationId }) => pauses.get(conversationId) !== "ENDED").map(({ buyer }) => firstName(publicPerson(buyer)));
}

/** A buyer can begin again whenever a letter has ended; a seller only goes on when nobody answered in time. */
function mayWrite(state: LetterState, { hold, phase }: MyDeal, role: LoiRole) {
  if (phase !== "OPEN" || hold || state === "aligned") return false;
  return role === "BUYER" || state === "expired" || state === "mine" || state === "theirs";
}

async function writingOf(viewerId: string, { letter, role, versions }: Thread, home: HomeFacts, draft: Draft | null, mine: { carried: boolean; terms: LoiTerms } | null): Promise<Writing> {
  const newest = versions.at(-1);
  const [earlier, evidence, funds, inLosAngeles, profile] = await Promise.all([
    hasEarlier(viewerId, letter.conversationId, role),
    role === "BUYER" ? preApprovalOf(prisma, viewerId) : null,
    newest ? null : fundsOf(prisma, viewerId),
    liesInLosAngeles(letter.propertyId),
    newest || mine ? null : prisma.buyerProfile.findUnique({ select: { downPayment: true, financing: true }, where: { userId: viewerId } }),
  ]);
  const base = newest?.terms ?? null;
  const terms = mine?.terms ?? base ?? firstTerms({
    downPayment: profile?.downPayment ? Number(profile.downPayment) : null, financing: profile?.financing ?? null,
    // A condo whose fee nobody has stated still has an HOA, only one that is not known.
    hoaMonthly: home.hoaMonthly ?? (home.type === "CONDO" || home.type === "TOWNHOUSE" ? 1 : null), price: home.price,
  });
  const changes = base ? changesOf(base, proposalOf(base, terms, role)).length : 0;
  return {
    base, carried: Boolean(mine?.carried && changes), changes, earlier, evidence, funds, inLosAngeles, terms, version: draft?.negotiationId === letter.id ? draft.draftVersion : 0,
  };
}

/** The city has taxes of its own, and an address does not say whether it lies inside. */
async function liesInLosAngeles(homeId: string) {
  const [areas, city] = await Promise.all([areasOfHomes(prisma, [homeId]), areaBySlug("los-angeles")]);
  const own = areas.get(homeId);
  return own?.size && city ? own.has(city.id) : null;
}

function versionLine({ role, versions }: Thread, version: Version): VersionLine {
  const { author, deadline, ended, number, sentAt, terms } = version;
  const before = answered(versions, version);
  return {
    by: author === role ? "you" : "them", changed: before && changesOf(before.terms, terms).map(nameOf), counter: isCounter(versions, version), deadline: deadline.toISOString(),
    ended: ended && { at: ended.at.toISOString(), how: ended.how }, number, price: (terms.price ?? 0) / 100, sentAt: sentAt.toISOString(),
  };
}

/** `other` is the other one's first name. */
function shownVersion(thread: Thread, version: Version, own: LoiOwnCosts | null, other: string): ShownVersion {
  const { role, versions } = thread;
  const { terms } = version;
  // What both agreed to stands for itself. The history tells how it came to be.
  const before = version.ended?.how === "AGREED" ? null : answered(versions, version);
  const sumsIn = (one: Version) => sumsOf(role, moneyOf(role, one, own), one.terms, other);
  const sums = sumsIn(version);
  return {
    ...versionLine(thread, version),
    against: before && (before.author === role ? "you" : "them"),
    difference: before && differenceOf(sumsIn(before), sums),
    glance: glanceAt(terms, role),
    open: openPoints(terms, before?.terms).map(nameOf),
    parts: readLetter(terms, before?.terms, role),
    sums,
  };
}
