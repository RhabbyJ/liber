import { LOI_CALCULATION_VERSION, NO_CONTACT, NO_OWN_COSTS, type LoiOwnCosts, type LoiTerms } from "@liber/validators";
import { OLD_LETTERS } from "@liber/validators/src/loi-old-letters.fixture";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { endDeals } from "../deals/deals";
import { home, undone } from "../test/database";
import { endLetter } from "./answer";
import { discardDraft } from "./draft";
import { earlierLetters } from "./earlier";
import { lettersAt, lettersOf } from "./letters";
import { myLetters } from "./list";
import { notedOtherwise, oldLetter, openDeal, otherHome, pass, READY, rival, seen, sentLetter, submit, write } from "./letters.test-helper";
import { saveOwnCosts } from "./own-costs";
import { readExchange } from "./read";
import { startLetter } from "./start";
import { refOf } from "./thread";

const rowsOf = ({ shown }: Awaited<ReturnType<typeof readExchange>>) => Object.fromEntries(shown!.parts.flatMap(({ rows }) => rows).map((row) => [row.key, row]));
/** Homes, people, ids and times differ between two letters, nothing else may. */
const anonymous = (...told: object[]) => JSON.stringify(told.map((one) => ({ ...one, home: null, other: null })))
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "id").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "time");

describe("the first letter", () => {
  it("begins with the asking price, the buyer's own way of paying and what the account knows, and asks the rest", () => undone(async (tx) => {
    const { buyerId, conversationId, profileId, propertyId } = await openDeal(tx);
    await tx.buyerProfile.update({ data: { downPayment: 300_000, financing: "CONVENTIONAL" }, where: { id: profileId } });
    await tx.sellerProperty.update({ data: { hoaMonthly: 420 }, where: { id: propertyId } });
    const letterId = await startLetter(buyerId, conversationId);
    const view = await readExchange(buyerId, letterId);
    const { email, name } = await tx.user.findUniqueOrThrow({ where: { id: buyerId } });
    expect(view).toMatchObject({ role: "BUYER", sequence: 0, shown: null, state: "unsent", versions: [] });
    expect(view.writing).toMatchObject({
      base: null, carried: false, evidence: { ready: false }, tour: null, version: 0,
      terms: { buyerContact: { ...NO_CONTACT, email }, buyerName: name, city: "NO", closingDays: 30, down: { cents: 30_000_000 }, financing: { loan: "CONVENTIONAL" }, hoaDocuments: { payer: "SELLER" }, loanDays: 17, price: 110_000_000 },
    });

    // Leaving and coming back goes on where it was, whatever the profile says by then.
    const version = await write(tx, buyerId, letterId, { ...READY, price: 105_000_000 });
    await tx.buyerProfile.update({ data: { financing: "OTHER" }, where: { id: profileId } });
    expect((await readExchange(buyerId, letterId)).writing).toMatchObject({ terms: { financing: { type: "CASH" }, price: 105_000_000 }, version });
  }));

  it("knows the tour both have agreed on, for whoever writes a version", () => undone(async (tx) => {
    const { buyerId, conversationId, sellerId } = await openDeal(tx);
    const letterId = await startLetter(buyerId, conversationId);
    const tour = async () => (await readExchange(buyerId, letterId)).writing!.tour;
    const add = (days: number, status: "CONFIRMED" | "PROPOSED") => {
      const at = new Date(Date.now() + days * 86_400_000);
      return tx.tour.create({
        data: {
          clientActionId: randomUUID(), conversationId, durationMinutes: 60, proposedByUserId: sellerId, slots: [at], status,
          ...(status === "CONFIRMED" ? { decidedAt: new Date(), decidedByUserId: buyerId, startsAt: at } : {}),
        },
      });
    };
    await add(1, "PROPOSED");
    expect(await tour()).toBeNull();
    const { startsAt } = await add(2, "CONFIRMED");
    expect(await tour()).toEqual({ at: startsAt!.toISOString(), minutes: 60 });
  }));

  it("offers the buyer to show their money, and says where that stands", () => undone(async (tx) => {
    const { buyerId, conversationId, profileId, sellerId } = await openDeal(tx);
    const letterId = await startLetter(buyerId, conversationId);
    const funds = async () => (await readExchange(buyerId, letterId)).writing!.funds;
    expect(await funds()).toEqual({ covers: null, state: "MISSING" });
    const { id } = await tx.verificationDocument.create({
      data: { buyerProfileId: profileId, documentType: "VERIFIED_FUNDS", storagePath: `${letterId}/funds`, userId: buyerId }, select: { id: true },
    });
    expect(await funds()).toEqual({ covers: null, state: "WAITING" });
    await tx.verificationDocument.update({ data: { reviewStatus: "REJECTED" }, select: { id: true }, where: { id } });
    expect(await funds()).toMatchObject({ state: "MISSING" });
    await tx.buyerBadge.create({ data: { badgeType: "VERIFIED_FUNDS", buyerProfileId: profileId, coversBudget: 700_000, expiresAt: new Date(Date.now() + 86_400_000) }, select: { id: true } });
    expect(await funds()).toEqual({ covers: 700_000, state: "CHECKED" });
    // It is never needed, and only the first letter asks about it.
    await submit(tx, buyerId, letterId);
    expect([await funds(), (await readExchange(sellerId, letterId)).writing!.funds]).toEqual([null, null]);
  }));

  it("stops with the deal, in words", () => undone(async (tx) => {
    const { buyerId, conversationId, inviteId, sellerId } = await openDeal(tx);
    const letterId = await startLetter(buyerId, conversationId);
    await endDeals(tx, { actorId: sellerId, inviteIds: [inviteId], reason: "CLOSED_BY_SELLER" });
    expect(await readExchange(buyerId, letterId)).toMatchObject({ deal: { kind: "ended", reason: "ENDED_BY_OTHER" }, shown: null, state: "stopped", writing: null });
  }));
});

describe("what each side sees", () => {
  it("gives the buyer no hint of what the seller has noted for themselves", () => undone(async (tx) => {
    const exchange = async (own?: LoiOwnCosts) => {
      const deal = await sentLetter(tx);
      if (own) await saveOwnCosts(deal.sellerId, deal.letterId, own);
      await submit(tx, deal.sellerId, deal.letterId, { closingDays: 45 });
      const answered = anonymous(await readExchange(deal.buyerId, deal.letterId));
      await submit(tx, deal.buyerId, deal.letterId, { closingDays: 40 });
      return { answered, countered: anonymous(await readExchange(deal.buyerId, deal.letterId)), deal, first: anonymous(await readExchange(deal.buyerId, deal.letterId, 2)) };
    };
    const [plain, costly] = [await exchange(), await exchange({ agent: { cents: 3_133_700 }, other: 1_234_600 })];
    // Word for word the same: so nothing in it, not even a total or a count, depends on them.
    expect([costly.answered, costly.countered, costly.first]).toEqual([plain.answered, plain.countered, plain.first]);

    const { own, shown, writing } = await readExchange(costly.deal.sellerId, costly.deal.letterId);
    expect([own, writing!.evidence]).toEqual([{ agent: { cents: 3_133_700 }, other: 1_234_600 }, null]);
    expect(shown!.sums.lines).toEqual(expect.arrayContaining([expect.objectContaining({ cents: -1_234_600, key: "sellerOther" }), expect.objectContaining({ cents: -3_133_700, key: "sellerAgent" })]));
  }));

  it("keeps the buyer's own costs and what they have written from the seller", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    await saveOwnCosts(buyerId, letterId, { agent: null, other: 7_654_300 });
    await write(tx, buyerId, letterId, { ...READY, special: "Not sent yet" });
    const view = JSON.stringify(await readExchange(sellerId, letterId));
    expect(view).not.toMatch(/7654300|76,543|Not sent yet/);
    expect((await readExchange(buyerId, letterId)).writing!.terms.special).toBe("Not sent yet");
  }));

  it("tells the seller what LiberDoor has checked about the buyer, as long as it counts for this letter", () => undone(async (tx) => {
    const loan: Partial<LoiTerms> = { down: { bps: 2_000 }, financing: { loan: "CONVENTIONAL", note: "", type: "LOAN" }, lender: { ...NO_CONTACT, company: "Sample Bank", email: "loans@example.com" }, loanDays: 17 };
    const { buyerId, conversationId, profileId, sellerId } = await openDeal(tx);
    const badge = (badgeType: "PRE_APPROVED" | "VERIFIED_FUNDS") =>
      tx.buyerBadge.create({ data: { badgeType, buyerProfileId: profileId, expiresAt: new Date(Date.now() + 86_400_000) }, select: { id: true } });
    const { id: approval } = await badge("PRE_APPROVED");
    await badge("VERIFIED_FUNDS");
    const letterId = await startLetter(buyerId, conversationId);
    await submit(tx, buyerId, letterId, { ...READY, ...loan });
    const sees = async (id: string) => {
      const [{ badges }, { open: [line] }] = [await readExchange(id, letterId), await myLetters(id)];
      expect(line!.badges).toEqual(badges);
      return badges.map(({ type }) => type).sort();
    };
    // Buyers know their own.
    expect([await sees(sellerId), await sees(buyerId)]).toEqual([["PRE_APPROVED", "VERIFIED_FUNDS"], []]);
    // A loan somebody was approved for says nothing about the money for a purchase in cash.
    await submit(tx, buyerId, letterId, { down: null, financing: { type: "CASH" }, lender: null, loanDays: null });
    expect(await sees(sellerId)).toEqual(["VERIFIED_FUNDS"]);
    await submit(tx, buyerId, letterId, loan);
    expect(await sees(sellerId)).toEqual(["PRE_APPROVED", "VERIFIED_FUNDS"]);
    // Good for the price of the letter, whatever the buyer looks for otherwise, and not for a dollar more. The amount stays with the buyer.
    const price = (await readExchange(buyerId, letterId)).writing!.terms.price! / 100;
    await tx.buyerBadge.update({ data: { coversBudget: price }, where: { id: approval } });
    expect(await sees(sellerId)).toEqual(["PRE_APPROVED", "VERIFIED_FUNDS"]);
    await tx.buyerBadge.update({ data: { coversBudget: price - 1 }, where: { id: approval } });
    expect(await sees(sellerId)).toEqual(["VERIFIED_FUNDS"]);
    expect(JSON.stringify([await readExchange(sellerId, letterId), await myLetters(sellerId)])).not.toMatch(/covers/i);
    await tx.buyerBadge.update({ data: { coversBudget: null }, where: { id: approval } });
    await tx.buyerBadge.update({ data: { expiresAt: new Date(Date.now() - 1_000) }, where: { id: approval } });
    expect(await sees(sellerId)).toEqual(["VERIFIED_FUNDS"]);
  }));

  it("counts what somebody notes for themselves in every letter for that home and every version, for good", () => undone(async (tx) => {
    const deal = await sentLetter(tx);
    const { buyerId, letterId, sellerId } = deal;
    const { buyerId: rivalId, letterId: other } = await rival(tx, deal, "Omar Haddad");
    const elsewhere = await rival(tx, { propertyId: await home(tx, sellerId), sellerId }, "Olive Osei");
    const sees = async (id: string, letter = letterId, version?: number) => { const { own, shown } = await readExchange(id, letter, version); return { own, total: shown!.sums.total! }; };
    const [before, theirs] = [await sees(sellerId), await sees(buyerId)];
    expect(before.own).toEqual({ agent: null, other: null });
    // A buyer has no agent to note here.
    await saveOwnCosts(buyerId, letterId, { agent: { bps: 9_999 }, other: 1_450_000 });
    expect(await sees(buyerId)).toEqual({ own: { agent: null, other: 1_450_000 }, total: theirs.total + 1_450_000 - 220_000 });

    await saveOwnCosts(sellerId, letterId, { agent: { bps: 250 }, other: null });
    const noted = { own: { agent: { bps: 250 }, other: null }, total: before.total - 2_750_000 };
    expect([await sees(sellerId), await sees(sellerId, other), await sees(sellerId, elsewhere.letterId)]).toEqual([noted, noted, before]);
    await submit(tx, sellerId, letterId, { closingDays: 45 });
    expect([await sees(sellerId), await sees(sellerId, letterId, 1)]).toEqual([noted, noted]);
    // It is no change of the letter, and stays when changes are thrown away.
    await write(tx, sellerId, letterId, { ...READY, closingDays: 60 });
    expect([await discardDraft(sellerId, letterId), await discardDraft(sellerId, letterId)]).toMatchObject([{ unsent: false }, { unsent: false }]);
    expect((await readExchange(sellerId, letterId)).writing).toMatchObject({ carried: false, changes: 0, version: 0 });

    await endLetter(buyerId, "agree", await seen(tx, letterId));
    expect([(await readExchange(sellerId, letterId)).state, await sees(sellerId)]).toEqual(["aligned", noted]);
    // Still when the letter is over, and without a hint to any buyer.
    await saveOwnCosts(sellerId, letterId, { agent: { cents: 100 }, other: 500_000 });
    expect(await sees(sellerId)).toEqual({ own: { agent: { cents: 100 }, other: 500_000 }, total: before.total + 220_000 - 500_100 });
    for (const [id, letter] of [[buyerId, letterId], [rivalId, other]] as const) expect(JSON.stringify(await readExchange(id, letter))).not.toMatch(/500000|500100|bps":250/);
  }));
});

describe("the home in a letter", () => {
  it("is the seller's as it is today, and the buyer's too until the seller takes it back", () => undone(async (tx) => {
    /** What each side's letter and list say of the home after this, when the seller has changed it afterwards. */
    const after = async (end: (deal: Awaited<ReturnType<typeof sentLetter>>) => Promise<unknown>) => {
      const deal = await sentLetter(tx);
      const { addressLine1 } = await tx.sellerProperty.findUniqueOrThrow({ select: { addressLine1: true }, where: { id: deal.propertyId } });
      await end(deal);
      const { identityVersion } = await tx.sellerProperty.update({ data: { description: "Must go.", price: 777_000 }, select: { identityVersion: true }, where: { id: deal.propertyId } });
      await tx.propertyImage.create({ data: { propertyId: deal.propertyId, propertyIdentityVersion: identityVersion, storagePath: `${deal.propertyId}/new` } });
      const sees = async (id: string) => {
        const [letter, { open, past }] = [await readExchange(id, deal.letterId), await myLetters(id)];
        expect([...open, ...past].map(({ home }) => home)).toEqual([letter.home]);
        const { address, description, isPast = false, photos, price } = letter.home;
        expect(address).toBe(addressLine1);
        return { description, isPast, photos: photos.length, price };
      };
      return { buyer: await sees(deal.buyerId), seller: await sees(deal.sellerId) };
    };
    const [asWritten, today] = [{ description: null, isPast: true, photos: 0, price: 1_100_000 }, { description: "Must go.", isPast: false, photos: 1, price: 777_000 }];
    const ended = (reason: "CLOSED_BY_BUYER" | "CLOSED_BY_SELLER") => ({ buyerId, inviteId, sellerId }: { buyerId: string; inviteId: string; sellerId: string }) =>
      endDeals(tx, { actorId: reason === "CLOSED_BY_BUYER" ? buyerId : sellerId, inviteIds: [inviteId], reason });
    const change = (data: { addressLine1: string } | { archivedAt: Date }) => ({ propertyId }: { propertyId: string }) =>
      tx.sellerProperty.update({ data, select: { id: true }, where: { id: propertyId } });

    expect(await after(async () => {})).toEqual({ buyer: today, seller: today });
    expect(await after(ended("CLOSED_BY_BUYER"))).toEqual({ buyer: today, seller: today });
    expect(await after(ended("CLOSED_BY_SELLER"))).toEqual({ buyer: asWritten, seller: today });
    expect(await after(change({ archivedAt: new Date() }))).toEqual({ buyer: asWritten, seller: today });
    // Another address is another home. The letter was about the old one, for both.
    expect(await after(change({ addressLine1: "99 Secret Lane" }))).toEqual({ buyer: asWritten, seller: asWritten });
  }));
});

describe("one exchange", () => {
  it("says what changed since the reader's own version, and opens any earlier one", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    await submit(tx, sellerId, letterId, { closingDays: 45, condition: "Sold as it is.", price: 118_000_000 });
    const { letterId: corrected } = await submit(tx, sellerId, letterId, { closingDays: 50 });
    const view = await readExchange(buyerId, letterId);
    expect(view).toMatchObject({ letterId: corrected, letterIds: [letterId, corrected], sequence: 2, state: "mine" });
    expect(view.versions).toMatchObject([
      { by: "you", changed: null, counter: false, ended: { how: "ANSWERED" }, number: 1, price: 1_100_000 },
      { by: "them", changed: ["price", "closing", "repairs"], counter: true, ended: { how: "REPLACED" }, number: 2 },
      { by: "them", changed: ["price", "closing", "repairs"], counter: true, ended: null, number: 3, price: 1_180_000 },
    ]);
    expect(view.shown).toMatchObject({ against: "you", number: 3 });
    expect(rowsOf(view)).toMatchObject({
      closingDays: { changed: true, value: "50 days after the contract", was: "30 days after the contract" }, condition: { changed: true, was: "not discussed" },
      // Follows the price, nobody changed it.
      deposit: { changed: false, value: "$35,400", was: "$33,000" }, price: { changed: true, value: "$1,180,000", was: "$1,100,000" },
    });

    const first = await readExchange(buyerId, corrected, 1);
    expect(first.shown).toMatchObject({ against: null, changed: null, difference: null, glance: { closing: "30 days", paying: "Cash" }, number: 1 });
    expect(view.shown!.difference).toBe(`$${((view.shown!.sums.total! - first.shown!.sums.total!) / 100).toLocaleString("en-US")} more`);
    expect(Object.values(rowsOf(first)).some(({ changed, was }) => changed || was)).toBe(false);
    expect((await readExchange(buyerId, corrected, 9)).shown!.number).toBe(3);
  }));

  it("puts what somebody was writing on the version that came in between", () => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    await write(tx, sellerId, letterId, { ...READY, price: 120_000_000 });
    await submit(tx, buyerId, letterId, { closingDays: 45 });
    const { version, writing } = { version: 0, ...(await readExchange(sellerId, letterId)) };
    expect(writing).toMatchObject({ base: { closingDays: 45, price: 110_000_000 }, carried: true, changes: 1, terms: { closingDays: 45, price: 120_000_000 }, version });
  }));

  it("can be taken up again by whoever may", () => undone(async (tx) => {
    const may = async (userId: string, letterId: string) => (await readExchange(userId, letterId)).writing !== null;
    const { buyerId, letterId, sellerId } = await sentLetter(tx);
    expect([await may(buyerId, letterId), await may(sellerId, letterId)]).toEqual([true, true]);
    await pass(tx, letterId);
    expect([await may(buyerId, letterId), await may(sellerId, letterId)]).toEqual([true, true]);
    expect(await readExchange(sellerId, letterId)).toMatchObject({ shown: { ended: { how: "EXPIRED" } }, state: "expired" });

    const declined = await sentLetter(tx);
    await endLetter(declined.sellerId, "decline", await seen(tx, declined.letterId));
    expect([await may(declined.buyerId, declined.letterId), await may(declined.sellerId, declined.letterId)]).toEqual([true, false]);
    // A new letter of the buyer is no counter, also when they correct it.
    await submit(tx, declined.buyerId, declined.letterId, { price: 115_000_000 });
    await submit(tx, declined.buyerId, declined.letterId, { price: 116_000_000 });
    expect((await readExchange(declined.sellerId, declined.letterId)).versions.map(({ counter }) => counter)).toEqual([false, false, false]);

    const paused = await sentLetter(tx);
    await tx.sellerAccess.update({ data: { status: "PENDING" }, where: { userId: paused.sellerId } });
    expect(await readExchange(paused.sellerId, paused.letterId)).toMatchObject({ deal: { cause: "account", kind: "hold" }, state: "mine", writing: null });
    expect((await readExchange(paused.buyerId, paused.letterId)).deal).toEqual({ kind: "hold" });
  }));
});

describe("letters from earlier versions of LiberDoor", () => {
  /** A counter by the seller, who also settles the two things older letters could leave open or say in a way that is not offered any more. */
  async function counter(tx: Tx, sellerId: string, letterId: string, change: Partial<LoiTerms> = {}) {
    const { city, possession } = (await readExchange(sellerId, letterId)).writing!.terms;
    const settled: Partial<LoiTerms> = { city: city ?? "NO", ...(possession.type === "RENT_BACK" ? { possession: { ...possession, paid: "MONTHLY" } } : {}) };
    await submit(tx, sellerId, letterId, { closingDays: 21, ...settled, ...change });
  }

  it.each([1, 3, 5, 7] as const)("open, read well and can be countered (calculation %i)", (calculationVersion) => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await oldLetter(tx, calculationVersion);
    for (const userId of [buyerId, sellerId]) {
      const { shown } = await readExchange(userId, letterId);
      const rows = shown!.parts.flatMap(({ rows: all }) => all);
      expect(rows.length).toBeGreaterThan(8);
      expect(rows.filter(({ note = "", value }) => value.trim() === "" || /undefined|null|NaN|\[object/.test(`${value} ${note}`))).toEqual([]);
      // Its sums stay the ones both saw then.
      expect(shown!.sums.basis.split(" ")[0]).toBe(calculationVersion === 1 ? "" : String(calculationVersion));
    }
    await counter(tx, sellerId, letterId, { special: "Countered today." });
    const { shown, versions } = await readExchange(buyerId, letterId);
    expect(versions).toHaveLength(2);
    // Other rates then, so the two sums are not held against each other.
    expect([shown!.against, shown!.difference, shown!.sums.basis.split(" ")[0]]).toEqual(["you", null, String(LOI_CALCULATION_VERSION)]);
    expect(shown!.changed).toEqual(expect.arrayContaining(["closing", "special terms"]));
  }));

  it.each([3, 5, 7] as const)("keep what each side had noted for itself, whoever sends the next version (calculation %i)", (calculationVersion) => undone(async (tx) => {
    const { buyerId, letterId, sellerId } = await oldLetter(tx, calculationVersion);
    const { own } = OLD_LETTERS[calculationVersion];
    const sees = async () => {
      const [buyers, sellers] = [await readExchange(buyerId, letterId), await readExchange(sellerId, letterId)];
      expect([buyers.own, sellers.own]).toEqual([own.BUYER ?? NO_OWN_COSTS, own.SELLER]);
      // It is counted, too: the price is $1,000,000 in all of them.
      expect(sellers.shown!.sums.lines).toContainEqual(expect.objectContaining({ cents: own.SELLER.agent.bps * -10_000, key: "sellerAgent" }));
    };
    await sees();
    await counter(tx, sellerId, letterId);
    await sees();
    await submit(tx, buyerId, letterId, { closingDays: 24 });
    await sees();
  }));

  it.each([3, 5, 7] as const)("tell neither side what the other one had noted in them (calculation %i)", (calculationVersion) => undone(async (tx) => {
    /** All that each of the two is told of a letter: as it came, after a counter by the seller, and after one by the buyer. */
    const told = async (letter?: ReturnType<typeof notedOtherwise>) => {
      const deal = await oldLetter(tx, calculationVersion, letter);
      const { buyerId, conversationId, letterId, sellerId } = deal;
      const [{ letterId: elsewhere }, { letterId: rivals }] = [await otherHome(tx, deal), await rival(tx, deal, "Omar Haddad")];
      const all = { BUYER: [] as string[], SELLER: [] as string[] };
      const listen = async () => {
        for (const [role, userId, another] of [["BUYER", buyerId, elsewhere], ["SELLER", sellerId, rivals]] as const) {
          const [{ open }, { letters }] = [await myLetters(userId), await earlierLetters(userId, another)];
          const [chats, lines] = [await lettersOf(userId, [conversationId]), await lettersAt(userId, [refOf(letterId, 1)])];
          all[role].push(anonymous(await readExchange(userId, letterId), await readExchange(userId, letterId, 1), ...open, ...letters, ...chats.values(), ...lines.values()));
        }
      };
      await listen();
      await counter(tx, sellerId, letterId);
      await listen();
      await submit(tx, buyerId, letterId, { closingDays: 24 });
      await listen();
      return all;
    };
    const plain = await told();
    for (const [noter, reader] of [["BUYER", "SELLER"], ["SELLER", "BUYER"]] as const) {
      const other = await told(notedOtherwise(calculationVersion, noter));
      // Word for word the same for the one, so nothing in it depends on the notes. Never the same for the other, so the comparison means something.
      expect(other[reader]).toEqual(plain[reader]);
      expect(other[noter].filter((words, at) => words === plain[noter][at])).toEqual([]);
      // Not even that there is something: "Nora pays: …" names only lines of the letter.
      expect(plain[reader].join()).not.toMatch(/ pays: [^"]*(your agent|other )/);
    }
  }));
});
