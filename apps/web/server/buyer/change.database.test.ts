import { prisma } from "@liber/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActionResult } from "../../lib/action-result";
import { formOfPart, textOfPart, type BuyerAnswers, type ProfilePart } from "../../lib/buyer-profile";
import type { Tx } from "../core/db";
import { as, buyer, form, home, invite, leaveSearch, person, refusal, seller, undone, waitingDeal } from "../test/database";
import { pause, publish, saveAbout, saveAreas, saveFeatures, saveHome, saveMoney } from "./actions";
import { publishProfile, saveProfile } from "./change";
import { ownProfile, profileNews } from "./profile";

afterEach(() => { vi.unstubAllEnvs(); });

type Action = (previous: null, form: FormData) => Promise<ActionResult<unknown>>;
type Fields = Parameters<typeof form>[0];
const send = (userId: string, action: Action, fields: Fields = {}) => as(userId, () => action(null, form(fields)));
const stored = (tx: Tx, userId: string) => tx.buyerProfile.findUnique({
  include: { desiredServiceAreas: { orderBy: { position: "asc" }, select: { serviceArea: { select: { slug: true } } } } }, where: { userId },
}).then((row) => row && { ...row, areas: row.desiredServiceAreas.map(({ serviceArea }) => serviceArea.slug), budgetMax: Number(row.budgetMax), budgetMin: row.budgetMin && Number(row.budgetMin) });
const listed = async (tx: Tx, profileId: string) => (await tx.$queryRaw<unknown[]>`SELECT 1 FROM app_private.listed_buyers WHERE profile_id = ${profileId}`).length === 1;
const close = (tx: Tx, slug: string) => tx.$executeRaw`UPDATE public.service_areas SET active = false WHERE slug = ${slug}`;
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
const own = (id: string) => ownProfile({ avatarVariant: null, buyerProfile: null, email: "", id, name: "Maya Rivera", roles: ["BUYER"], sellerStatus: null });
const place = (slug: string) => ({ closed: false, context: "", name: slug, slug, within: [] });
const SAVE = { about: saveAbout, areas: saveAreas, features: saveFeatures, home: saveHome, money: saveMoney };
/** What a page sends that was opened with the answers `seen`: the part as somebody left it there, and as it was. */
const fromPage = (userId: string, part: ProfilePart, seen: BuyerAnswers, change: Partial<BuyerAnswers>) =>
  as(userId, () => SAVE[part](null, formOfPart(part, { ...seen, ...change }, textOfPart(part, seen))));

describe("filling in a profile", () => {
  it("keeps every part as soon as it is saved, as a draft nobody can find", () => undone(async (tx) => {
    const userId = await person(tx, ["BUYER"]);
    expect(await send(userId, saveAreas, { areas: ["venice", "pasadena"] })).toMatchObject({ message: "Saved", ok: true });
    expect(await send(userId, saveHome, { bedroomsMin: "3", homeTypes: ["HOME", "CONDO"], squareFeetMin: "1,850" })).toMatchObject({ ok: true });
    expect(await send(userId, saveFeatures, { mustHaves: "GARAGE", niceToHaves: ["GARAGE", "POOL"] })).toMatchObject({ ok: true });
    expect(await send(userId, saveMoney, { budgetMax: "$1.2M", budgetMin: "900k", financing: "CONVENTIONAL" })).toMatchObject({ ok: true });
    expect(await send(userId, saveAbout, { bio: "  A garage matters more than a garden. " })).toMatchObject({ ok: true });
    const profile = await stored(tx, userId);
    expect(profile).toMatchObject({
      areas: ["venice", "pasadena"], bedroomsMin: 3, bio: "A garage matters more than a garden.", budgetMax: 1_200_000, budgetMin: 900_000, homeTypes: ["HOME", "CONDO"],
      mustHaves: ["GARAGE"], niceToHaves: ["POOL"], publishedAt: null, squareFeetMin: 1_850, status: "DRAFT",
    });
    expect(await listed(tx, profile!.id)).toBe(false);
  }));

  it("is for buyers only, and only for oneself", () => undone(async (tx) => {
    const sellerId = await seller(tx);
    for (const action of [saveAreas, saveHome, saveFeatures, saveMoney, saveAbout, publish, pause]) {
      expect(await send(sellerId, action, { areas: "pasadena", budgetMax: "900000", homeTypes: "HOME" })).toMatchObject({ code: "NOT_FOUND", ok: false });
      expect(await action(null, form({}))).toMatchObject({ code: "SIGNED_OUT", ok: false });
    }
    expect(await tx.buyerProfile.count({ where: { userId: sellerId } })).toBe(0);
  }));

  it("changes only the part that was sent", () => undone(async (tx) => {
    const { userId } = await buyer(tx, "Maya Rivera", { bedroomsMin: 3, bio: "Hello.", financing: "CASH", mustHaves: ["YARD"] });
    await send(userId, saveMoney, { budgetMax: "950000", timeline: "ASAP" });
    await send(userId, saveHome, { bathroomsMin: "2", homeTypes: "TOWNHOUSE" });
    expect(await stored(tx, userId)).toMatchObject({ areas: ["pasadena"], bedroomsMin: null, bio: "Hello.", budgetMax: 950_000, financing: null, homeTypes: ["TOWNHOUSE"], mustHaves: ["YARD"], timeline: "ASAP" });
  }));

  it("moves places around: another main one, one less, the same ones again", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx);
    for (const areas of [["pasadena", "venice", "burbank"], ["burbank", "pasadena", "venice"], ["venice", "burbank"], ["venice", "burbank"]]) {
      expect(await send(userId, saveAreas, { areas })).toMatchObject({ ok: true });
      await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE");
      await tx.$executeRawUnsafe("SET CONSTRAINTS ALL DEFERRED");
      expect((await stored(tx, userId))!.areas).toEqual(areas);
    }
    expect(await listed(tx, profileId)).toBe(true);
  }));

  it("takes places only from the list", () => undone(async (tx) => {
    const { userId } = await buyer(tx);
    for (const areas of [["atlantis"], ["pasadena", "atlantis"]]) {
      expect(await send(userId, saveAreas, { areas })).toMatchObject({ errors: { areas: "Choose your places from the list." }, ok: false });
    }
    expect(await send(userId, saveAreas, { areas: ["venice", "burbank", "glendale", "torrance", "malibu", "arcadia"] })).toMatchObject({ errors: { areas: "Choose up to 5 places." }, ok: false });
    expect((await stored(tx, userId))!.areas).toEqual(["pasadena"]);
  }));

  it("forgets what land cannot have once it is online, whichever window sends it", () => undone(async (tx) => {
    const { userId } = await buyer(tx, "Maya Rivera", { bedroomsMin: 3, mustHaves: ["GARAGE"], niceToHaves: ["POOL"] });
    await send(userId, saveHome, { bedroomsMin: "3", homeTypes: "LAND", lotSizeMin: "5000" });
    expect(await stored(tx, userId)).toMatchObject({ bedroomsMin: null, homeTypes: ["LAND"], lotSizeMin: 5_000, mustHaves: [], niceToHaves: [] });
    await send(userId, saveFeatures, { mustHaves: "GARAGE" });
    expect(await stored(tx, userId)).toMatchObject({ mustHaves: [] });
  }));

  it("keeps everything in a draft, so changing one's mind costs nothing, and leaves it out only when it is published", () => undone(async (tx) => {
    const userId = await person(tx, ["BUYER"]);
    const all = { bedroomsMin: 3, homeTypes: ["HOME"], lotSizeMin: 5_000, mustHaves: ["GARAGE"], niceToHaves: ["POOL"] };
    await send(userId, saveAreas, { areas: "venice" });
    await send(userId, saveFeatures, { mustHaves: "GARAGE", niceToHaves: "POOL" });
    await send(userId, saveMoney, { budgetMax: "850000", downPayment: "170000", financing: "CASH" });
    for (const homeTypes of ["HOME", "LAND", "HOME"]) await send(userId, saveHome, { bedroomsMin: "3", homeTypes, lotSizeMin: "5000" });
    expect(await stored(tx, userId)).toMatchObject(all);

    await send(userId, saveHome, { bedroomsMin: "3", homeTypes: "LAND", lotSizeMin: "5000" });
    expect(await stored(tx, userId)).toMatchObject({ ...all, homeTypes: ["LAND"] });
    expect(await send(userId, publish)).toMatchObject({ ok: true });
    expect(await stored(tx, userId)).toMatchObject({ bedroomsMin: null, budgetMax: 850_000, downPayment: null, homeTypes: ["LAND"], lotSizeMin: 5_000, mustHaves: [], niceToHaves: [] });
  }));

  it("keeps contact details out of the text and says what it found", () => undone(async (tx) => {
    const { userId } = await buyer(tx, "Maya Rivera", { bio: "Hello." });
    const answer = await send(userId, saveAbout, { bio: "Call me: (310) 555-0142" });
    expect(answer).toMatchObject({ ok: false });
    expect(!answer.ok && answer.errors?.bio).toContain("a phone number");
    expect((await stored(tx, userId))!.bio).toBe("Hello.");
  }));

  it("lets a draft have gaps, and a profile that was online none", () => undone(async (tx) => {
    const draft = await person(tx, ["BUYER"]);
    for (const [action, fields] of [[saveAreas, {}], [saveHome, { bedroomsMin: "2" }], [saveMoney, { budgetMin: "500000" }]] as const) expect(await send(draft, action, fields)).toMatchObject({ ok: true });

    for (const status of ["ACTIVE", "PAUSED"] as const) {
      const { userId } = await buyer(tx, "Maya Rivera", { status });
      expect(await send(userId, saveAreas)).toMatchObject({ errors: { areas: "Choose at least one place." }, ok: false });
      expect(await send(userId, saveHome, { bedroomsMin: "2" })).toMatchObject({ errors: { homeTypes: "Choose at least one home type." }, ok: false });
      expect(await send(userId, saveMoney, { budgetMin: "500000" })).toMatchObject({ errors: { budgetMax: "Enter your highest price." }, ok: false });
      expect(await stored(tx, userId)).toMatchObject({ areas: ["pasadena"], bedroomsMin: null, budgetMax: 1_200_000, status });
    }
  }));
});

describe("a page that was opened before another window changed something", () => {
  it("changes what somebody changed on it, and nothing else", () => undone(async (tx) => {
    const { userId } = await buyer(tx, "Maya Rivera", {
      bedroomsMin: 3, budgetMin: 700_000, downPayment: 200_000, financing: "CONVENTIONAL", mustHaves: ["GARAGE", "YARD"], niceToHaves: ["VIEW"], squareFeetMax: 3_000, squareFeetMin: 1_500,
    });
    const { answers: seen } = await own(userId);
    // The other window.
    await fromPage(userId, "money", seen, { budgetMax: 900_000, budgetMin: null, downPayment: null, financing: "CASH" });
    await fromPage(userId, "home", seen, { bathroomsMin: 2, homeTypes: ["HOME", "CONDO"] });
    await fromPage(userId, "features", seen, { mustHaves: ["GARAGE"], niceToHaves: ["VIEW", "POOL"] });
    await fromPage(userId, "about", seen, { bio: "Close to a park." });
    await fromPage(userId, "areas", seen, { areas: [place("venice"), ...seen.areas] });

    // The page that is still open.
    expect(await fromPage(userId, "money", seen, { timeline: "ASAP" })).toMatchObject({ ok: true });
    expect(await fromPage(userId, "home", seen, { homeTypes: ["TOWNHOUSE"], squareFeetMax: null })).toMatchObject({ ok: true });
    expect(await fromPage(userId, "features", seen, { mustHaves: ["GARAGE", "YARD", "POOL"] })).toMatchObject({ ok: true });
    expect(await fromPage(userId, "about", seen, {})).toMatchObject({ ok: true });
    expect(await fromPage(userId, "areas", seen, { areas: [place("burbank"), ...seen.areas] })).toMatchObject({ ok: true });
    expect(await stored(tx, userId)).toMatchObject({
      areas: ["burbank", "pasadena", "venice"], bathroomsMin: expect.anything(), bedroomsMin: 3, bio: "Close to a park.", budgetMax: 900_000, budgetMin: null, downPayment: null,
      financing: "CASH", homeTypes: ["CONDO", "TOWNHOUSE"], mustHaves: ["POOL", "GARAGE"].sort(), niceToHaves: ["VIEW"], squareFeetMax: null, squareFeetMin: 1_500, timeline: "ASAP",
    });
  }));

  it("is told to load again when each was right and the two do not go together", () => undone(async (tx) => {
    const { userId } = await buyer(tx, "Maya Rivera", { budgetMax: 1_200_000, financing: "CONVENTIONAL" });
    const again = { code: "OUT_OF_DATE", message: "You changed this in another window too, and the two don't go together. Load this page again.", ok: false };
    const { answers: seen } = await own(userId);
    await fromPage(userId, "money", seen, { downPayment: 1_100_000 });
    expect(await fromPage(userId, "money", seen, { budgetMax: 1_000_000 })).toEqual(expect.objectContaining(again));
    expect(await stored(tx, userId)).toMatchObject({ budgetMax: 1_200_000 });
    // On a page that shows both it is a mistake like any other.
    expect(await fromPage(userId, "money", (await own(userId)).answers, { budgetMax: 1_000_000 })).toMatchObject({ code: "INVALID", errors: { downPayment: "This is more than your highest price." } });

    await fromPage(userId, "areas", seen, { areas: ["pasadena", "venice", "burbank"].map(place) });
    expect(await fromPage(userId, "areas", seen, { areas: ["pasadena", "glendale", "torrance", "malibu"].map(place) })).toMatchObject(again);
    const { answers: three } = await own(userId);
    await fromPage(userId, "areas", three, { areas: [place("venice")] });
    expect(await fromPage(userId, "areas", three, { areas: ["pasadena", "burbank"].map(place) })).toMatchObject(again);
    expect((await stored(tx, userId))!.areas).toEqual(["venice"]);
  }));

  it("never writes its words over those of the other window", () => undone(async (tx) => {
    const { userId } = await buyer(tx, "Maya Rivera", { bio: "Close to a park." });
    const { answers: seen } = await own(userId);
    const long = "Close to a park.\nWe have two dogs, and we can wait for the right home.";
    expect(await fromPage(userId, "about", seen, { bio: long })).toMatchObject({ ok: true });
    expect(await fromPage(userId, "about", seen, { bio: "Close to a big park." })).toEqual(expect.objectContaining({
      code: "OUT_OF_DATE", message: "You changed these words in another window too. Copy what you wrote here, then load this page again.",
    }));
    expect((await stored(tx, userId))!.bio).toBe(long);
    // The same words twice, nothing changed here, and a page that has read them.
    expect(await fromPage(userId, "about", seen, { bio: long })).toMatchObject({ ok: true });
    expect(await fromPage(userId, "about", seen, {})).toMatchObject({ ok: true });
    expect(await fromPage(userId, "about", (await own(userId)).answers, { bio: "Close to a big park." })).toMatchObject({ ok: true });
  }));

  it("counts as a whole when it does not say what it had", () => undone(async (tx) => {
    const { userId } = await buyer(tx, "Maya Rivera", { financing: "CASH", timeline: "ASAP" });
    for (const before of ["{", "[]", "null", JSON.stringify({ budgetMax: "a lot" })]) {
      await tx.buyerProfile.update({ data: { financing: "CASH", timeline: "ASAP" }, where: { userId } });
      expect(await send(userId, saveMoney, { before, budgetMax: "900000" })).toMatchObject({ ok: true });
      expect(await stored(tx, userId)).toMatchObject({ budgetMax: 900_000, financing: null, timeline: null });
    }
  }));
});

describe("publishing", () => {
  it("names everything that is missing, and then puts the profile online", () => undone(async (tx) => {
    const userId = await person(tx, ["BUYER"]);
    expect(await send(userId, publish)).toMatchObject({ errors: { areas: expect.any(String), budgetMax: expect.any(String), homeTypes: expect.any(String) }, ok: false });
    expect(await stored(tx, userId)).toBeNull();
    await send(userId, saveAreas, { areas: "venice" });
    await send(userId, saveHome, { homeTypes: "HOME" });
    expect(await send(userId, publish)).toMatchObject({ errors: { budgetMax: "Enter your highest price." }, message: "Enter your highest price.", ok: false });
    await send(userId, saveMoney, { budgetMax: "850,000" });
    expect(await send(userId, publish)).toMatchObject({ next: "/buyer/profile?published=1", ok: true });
    const profile = await stored(tx, userId);
    expect(profile).toMatchObject({ publishedAt: expect.any(Date), status: "ACTIVE" });
    expect(await listed(tx, profile!.id)).toBe(true);
    // A second press, or a second tab.
    expect(await send(userId, publish)).toEqual({ message: "Sellers can find you now", ok: true });
    expect((await stored(tx, userId))!.publishedAt).toEqual(profile!.publishedAt);
  }));

  it("ends neither invites nor chats when it is paused, and comes back complete", () => undone(async (tx) => {
    const { buyerId, inviteId, profileId, sellerId } = await waitingDeal(tx);
    const open = await invite(tx, { profileId, propertyId: await home(tx, sellerId), sellerId });
    await tx.invite.update({ data: { acceptedAt: new Date() }, where: { id: open.inviteId } });
    const phases = () => tx.$queryRaw`SELECT invite_id, phase, hold FROM app_private.deals WHERE buyer_id = ${buyerId}::uuid ORDER BY phase`;
    const before = await phases();
    expect(before).toEqual([{ hold: null, invite_id: open.inviteId, phase: "OPEN" }, { hold: null, invite_id: inviteId, phase: "WAITING" }]);

    expect(await send(buyerId, pause)).toMatchObject({ message: "Paused", ok: true });
    const { pausedAt } = (await stored(tx, buyerId))!;
    expect(Date.now() - pausedAt!.getTime()).toBeLessThan(60_000);
    // Once more, from another window: it is paused since the first time.
    expect(await send(buyerId, pause)).toMatchObject({ ok: true });
    expect((await stored(tx, buyerId))!.pausedAt).toEqual(pausedAt);
    expect(await listed(tx, profileId)).toBe(false);
    expect(await phases()).toEqual(before);

    // Paused, and still free to change what they look for.
    expect(await send(buyerId, saveMoney, { budgetMax: "1300000" })).toMatchObject({ ok: true });
    expect((await stored(tx, buyerId))!.status).toBe("PAUSED");
    expect(await send(buyerId, publish)).toEqual({ message: "Sellers can find you now", ok: true });
    expect((await stored(tx, buyerId))!.pausedAt).toBeNull();
    expect(await listed(tx, profileId)).toBe(true);
    expect(await phases()).toEqual(before);
  }));

  it("is new for sellers after a week away, and not after switching it off and on", () => undone(async (tx) => {
    const old = daysAgo(90);
    const { userId } = await buyer(tx, "Maya Rivera", { criteriaChangedAt: old, publishedAt: old });
    const after = async (days: number) => {
      await send(userId, pause);
      await tx.buyerProfile.update({ data: { pausedAt: daysAgo(days) }, where: { userId } });
      // Whoever comes back looks at their answers first. That does not make the pause shorter.
      await send(userId, saveMoney, { budgetMax: "1300000" });
      expect(await send(userId, publish)).toMatchObject({ ok: true });
      const { criteriaChangedAt, publishedAt } = (await stored(tx, userId))!;
      return { forAlerts: criteriaChangedAt > old, isNew: publishedAt! > old };
    };
    expect(await after(6)).toEqual({ forAlerts: true, isNew: false });
    expect(await after(8)).toEqual({ forAlerts: true, isNew: true });
  }));

  it("has nothing to pause before the first time", () => undone(async (tx) => {
    const userId = await person(tx, ["BUYER"]);
    expect(await send(userId, pause)).toMatchObject({ code: "CONFLICT", ok: false });
    expect(await stored(tx, userId)).toBeNull();
  }));
});

describe("the dates sellers and alerts go by", () => {
  it("tells another wish from another word", () => undone(async (tx) => {
    const old = daysAgo(40);
    const { userId } = await buyer(tx, "Maya Rivera", { bio: "Hello.", criteriaChangedAt: old, downPayment: 100_000, financing: "CONVENTIONAL", lastRefreshedAt: old, mustHaves: ["YARD", "POOL"] });
    const after = async (action: Action, fields: Fields) => {
      await tx.buyerProfile.update({ data: { criteriaChangedAt: old, lastRefreshedAt: old }, where: { userId } });
      expect(await send(userId, action, fields)).toMatchObject({ ok: true });
      const row = await stored(tx, userId);
      return { fresh: row!.lastRefreshedAt > old, other: row!.criteriaChangedAt > old };
    };
    const money = { budgetMax: "1200000", downPayment: "100000", financing: "CONVENTIONAL" };
    expect(await after(saveAbout, { bio: "Hello!" })).toEqual({ fresh: true, other: false });
    expect(await after(saveMoney, { ...money, downPayment: "200000" })).toEqual({ fresh: true, other: false });
    expect(await after(saveHome, { homeTypes: "HOME" })).toEqual({ fresh: true, other: false });
    expect(await after(saveFeatures, { mustHaves: ["POOL", "YARD"] })).toEqual({ fresh: true, other: false });
    expect(await after(saveAreas, { areas: ["pasadena"] })).toEqual({ fresh: true, other: false });
    expect(await after(saveAreas, { areas: ["pasadena", "venice"] })).toEqual({ fresh: true, other: true });
    expect(await after(saveAreas, { areas: ["venice", "pasadena"] })).toEqual({ fresh: true, other: false });
    expect(await after(saveMoney, { ...money, budgetMax: "1,250,000" })).toEqual({ fresh: true, other: true });
    expect(await after(saveMoney, { ...money, budgetMax: "1,250,000", timeline: "ASAP" })).toEqual({ fresh: true, other: true });
    expect(await after(saveHome, { bathroomsMin: "2.5", homeTypes: "HOME" })).toEqual({ fresh: true, other: true });
    expect(await after(saveFeatures, { mustHaves: "YARD", niceToHaves: "POOL" })).toEqual({ fresh: true, other: true });
  }));

});

it("tells the buyer how many invites wait for them and how many sellers looked, and nothing that is over", () => undone(async (tx) => {
  const { profileId, sellerId } = await waitingDeal(tx);
  const answered = await invite(tx, { profileId, propertyId: await home(tx, sellerId), sellerId });
  await tx.invite.update({ data: { acceptedAt: new Date() }, where: { id: answered.inviteId } });
  await tx.sellerBuyerMark.createMany({
    data: [{ lastViewedAt: new Date(), sellerId }, { lastViewedAt: daysAgo(20), sellerId: await seller(tx, "Omar Haddad") }].map((mark) => ({ ...mark, buyerProfileId: profileId })),
  });
  expect(await profileNews(profileId)).toEqual({ invites: 1, views: { total: 2, week: 1 } });
  // On hold while the team hides the profile: there is nothing to answer.
  await tx.buyerProfile.update({ data: { hiddenAt: new Date() }, where: { id: profileId } });
  expect((await profileNews(profileId)).invites).toBe(0);
}));

describe("a profile the team has hidden", () => {
  it("can be corrected, and only a real change tells the team", () => undone(async (tx) => {
    const hiddenAt = daysAgo(1);
    const { profileId, userId } = await buyer(tx, "Maya Rivera", { bio: "My church is close by.", hiddenAt, hiddenReason: "Religion in the text.", lastRefreshedAt: daysAgo(3) });
    const waits = async () => (await stored(tx, userId))!.lastRefreshedAt > hiddenAt;
    expect(await send(userId, saveMoney, { budgetMax: "1200000" })).toMatchObject({ ok: true });
    await send(userId, pause);
    expect(await send(userId, publish)).toEqual({ message: "Saved", ok: true });
    expect(await waits()).toBe(false);
    expect((await own(userId)).hidden).toEqual({ changed: false, reason: "Religion in the text." });
    expect(await send(userId, saveAbout, { bio: "Close to a park." })).toMatchObject({ ok: true });
    expect(await waits()).toBe(true);
    expect((await own(userId)).hidden).toEqual({ changed: true, reason: "Religion in the text." });
    expect(await stored(tx, userId)).toMatchObject({ hiddenAt, hiddenReason: "Religion in the text." });
    expect(await listed(tx, profileId)).toBe(false);
  }));
});

describe("a place LiberDoor no longer covers", () => {
  it("takes the profile offline when no other one is open, until another one is chosen", () => undone(async (tx) => {
    const { userId } = await buyer(tx);
    await send(userId, saveAreas, { areas: ["vernon", "90058"] });
    await close(tx, "90058");
    expect((await stored(tx, userId))!.status).toBe("ACTIVE");
    await close(tx, "vernon");
    expect(await stored(tx, userId)).toMatchObject({ publishedAt: expect.any(Date), status: "DRAFT" });
    const { answers, problems, publishedAt, status } = await own(userId);
    // A bare number would say little, also once nothing is there any more.
    expect(answers.areas).toMatchObject([{ closed: true, name: "Vernon" }, { closed: true, name: expect.stringMatching(/^[A-Z][A-Za-z -]+ 90058$/) }]);
    expect({ problems, publishedAt, status }).toEqual({ problems: { areas: `LiberDoor no longer covers Vernon and ${answers.areas[1]!.name}. Choose another place.` }, publishedAt: expect.any(String), status: "DRAFT" });

    expect(await send(userId, publish)).toMatchObject({ errors: problems, ok: false });
    expect(await send(userId, saveAreas, { areas: ["vernon", "90058"] })).toMatchObject({ errors: problems, ok: false });
    expect(await send(userId, saveHome, { homeTypes: "CONDO" })).toMatchObject({ ok: true });
    expect(await send(userId, saveAreas, { areas: ["pasadena"] })).toMatchObject({ ok: true });
    expect(await send(userId, publish)).toEqual({ message: "Sellers can find you now", ok: true });
    expect((await stored(tx, userId))!.status).toBe("ACTIVE");
  }));

  it("changes nothing for sellers while another one is open, and is named on the buyer's own page", () => undone(async (tx) => {
    const { profileId, userId } = await buyer(tx);
    await send(userId, saveAreas, { areas: ["vernon", "pasadena"] });
    await close(tx, "vernon");
    expect(await listed(tx, profileId)).toBe(true);
    expect(await own(userId)).toMatchObject({ problems: { areas: "LiberDoor no longer covers Vernon. Remove it or choose another place." }, status: "ACTIVE" });
    expect(await send(userId, saveMoney, { budgetMax: "1,100,000" })).toMatchObject({ ok: true });
    expect(await send(userId, saveAreas, { areas: ["pasadena", "vernon", "venice"] })).toMatchObject({ errors: { areas: "LiberDoor no longer covers Vernon. Remove it or choose another place." }, ok: false });
    await send(userId, pause);
    expect(await send(userId, publish)).toEqual({ message: "Sellers can find you now", ok: true });
    expect(await listed(tx, profileId)).toBe(true);
  }));

  it("is explained in words even when it closes in the same moment", () => undone(async (tx) => {
    const { userId } = await buyer(tx);
    await send(userId, pause);
    await send(userId, saveAreas, { areas: ["vernon"] });
    // Between the check and the end of the transaction, which is when the database looks again.
    const findMany = tx.buyerProfile.update.bind(tx.buyerProfile);
    const update = vi.spyOn(tx.buyerProfile, "update").mockImplementation((async (query: Parameters<typeof findMany>[0]) => {
      await close(tx, "vernon");
      const row = await findMany(query);
      await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE");
      return row;
    }) as never);
    const error = await refusal(tx, () => publishProfile(userId));
    update.mockRestore();
    expect(error).toMatchObject({ code: "OUT_OF_DATE", message: "One of your places was just closed. Load this page again and choose another one." });
  }));
});

describe("at the same moment", () => {
  it("makes one profile out of the first saves and loses none of them", async () => {
    const userId = await person(prisma, ["BUYER"]);
    try {
      await Promise.all([
        saveProfile(userId, "areas", { areas: ["pasadena"] }),
        saveProfile(userId, "home", { homeTypes: ["HOME"] }),
        saveProfile(userId, "money", { budgetMax: 900_000 }),
        saveProfile(userId, "areas", { areas: ["pasadena"] }),
      ]);
      const published = await Promise.all([publishProfile(userId), publishProfile(userId), publishProfile(userId)]);
      expect(published.filter(({ first }) => first)).toHaveLength(1);
      expect(await stored(prisma, userId)).toMatchObject({ areas: ["pasadena"], budgetMax: 900_000, homeTypes: ["HOME"], status: "ACTIVE" });
      await Promise.all([["venice", "pasadena"], ["burbank", "venice"], ["pasadena"]].map((areas) => saveProfile(userId, "areas", { areas })));
      expect([["venice", "pasadena"], ["burbank", "venice"], ["pasadena"]]).toContainEqual((await stored(prisma, userId))!.areas);

      // Windows that each say what they had.
      await saveProfile(userId, "areas", { areas: ["pasadena"] });
      await Promise.all(["venice", "burbank", "glendale"].map((slug) => saveProfile(userId, "areas", { areas: ["pasadena", slug] }, { areas: ["pasadena"] })));
      const { areas } = (await stored(prisma, userId))!;
      expect([areas[0], ...areas.slice(1).sort()]).toEqual(["pasadena", "burbank", "glendale", "venice"]);
    } finally {
      await leaveSearch([userId]);
      await prisma.user.delete({ where: { id: userId } });
      await prisma.$executeRaw`DELETE FROM auth.users WHERE id = ${userId}::uuid`;
    }
  });
});
