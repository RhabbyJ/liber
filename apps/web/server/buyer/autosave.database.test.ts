import { expect, it } from "vitest";
import { createAutosave } from "../../components/profile/autosave";
import type { ActionResult } from "../../lib/action-result";
import { lackedIn, type ProfilePart } from "../../lib/buyer-profile";
import type { Tx } from "../core/db";
import { as, person, undone } from "../test/database";
import { publish, saveAbout, saveAreas, saveFeatures, saveHome, saveMoney } from "./actions";
import { ownProfile } from "./profile";

// The pages of a first profile together with the server behind them: what somebody typed there is what is stored.

const SAVE = { about: saveAbout, areas: saveAreas, features: saveFeatures, home: saveHome, money: saveMoney };
const place = (slug: string) => ({ closed: false, context: "", name: slug, slug, within: [] });
const online = (userId: string) => as(userId, () => publish(null, new FormData()));
const stored = (tx: Tx, userId: string) => tx.buyerProfile.findUniqueOrThrow({
  select: {
    bio: true, budgetMax: true, desiredServiceAreas: { orderBy: { position: "asc" }, select: { serviceArea: { select: { slug: true } } } }, homeTypes: true, mustHaves: true, niceToHaves: true,
    status: true, timeline: true,
  }, where: { userId },
}).then(({ budgetMax, desiredServiceAreas, ...row }) => ({ ...row, areas: desiredServiceAreas.map(({ serviceArea }) => serviceArea.slug), budgetMax: Number(budgetMax) }));

/** Opens the page as it is now. `lose`: the next answer gets lost on its way back, after the server has done its work. */
async function open(userId: string) {
  const { answers } = await ownProfile({ avatarVariant: null, buyerProfile: null, email: "", id: userId, name: "Maya Rivera", roles: ["BUYER"], sellerStatus: null });
  let isLost = false;
  const autosave = createAutosave(answers, async (part: ProfilePart, form): Promise<ActionResult> => {
    const result = await as(userId, () => SAVE[part](null, form));
    if (!isLost) return result;
    isLost = false;
    return { code: "UNANSWERED", message: "LiberDoor didn't answer.", ok: false };
  });
  return { ...autosave, lose: () => { isLost = true; } };
}

it("keeps the features of somebody who looks at land for a moment", () => undone(async (tx) => {
  const userId = await person(tx, ["BUYER"]);
  const page = await open(userId);
  page.change({ areas: [place("venice")], budgetMax: 850_000, homeTypes: ["HOME"], mustHaves: ["GARAGE"], niceToHaves: ["POOL"] });
  expect(await page.save()).toBeNull();
  for (const homeTypes of [["LAND"], ["HOME"]] as const) {
    page.change({ homeTypes: [...homeTypes] });
    expect(await page.save()).toBeNull();
  }
  expect(await online(userId)).toMatchObject({ ok: true });
  expect(await stored(tx, userId)).toMatchObject({ homeTypes: ["HOME"], mustHaves: ["GARAGE"], niceToHaves: ["POOL"], status: "ACTIVE" });
}));

it("stores the price that is on the screen, also when an answer got lost on the way", () => undone(async (tx) => {
  const userId = await person(tx, ["BUYER"]);
  const page = await open(userId);
  page.change({ areas: [place("venice")], budgetMax: 850_000, homeTypes: ["HOME"] });
  await page.save();
  page.lose();
  page.change({ budgetMax: 1_900_000 });
  expect(await page.save()).toMatchObject({ code: "UNANSWERED" });
  expect(await stored(tx, userId)).toMatchObject({ budgetMax: 1_900_000 });
  // Back to what the page knows as stored.
  page.change({ budgetMax: 850_000 });
  expect(await page.save()).toBeNull();
  expect(await stored(tx, userId)).toMatchObject({ budgetMax: 850_000 });
}));

it("undoes nothing that was answered in another window, also not in a profile that is online by now", () => undone(async (tx) => {
  const userId = await person(tx, ["BUYER"]);
  const old = await open(userId);
  const other = await open(userId);
  other.change({ areas: [place("venice"), place("burbank")], bio: "Close to a park.", budgetMax: 850_000, homeTypes: ["HOME", "CONDO"], mustHaves: ["GARAGE"] });
  await other.save();
  await online(userId);

  old.change({ areas: [place("pasadena")], homeTypes: ["TOWNHOUSE"], niceToHaves: ["POOL"], timeline: "ASAP" });
  expect(await old.save()).toBeNull();
  expect(await stored(tx, userId)).toEqual({
    areas: ["pasadena", "venice", "burbank"], bio: "Close to a park.", budgetMax: 850_000, homeTypes: ["HOME", "CONDO", "TOWNHOUSE"], mustHaves: ["GARAGE"], niceToHaves: ["POOL"],
    status: "ACTIVE", timeline: "ASAP",
  });
}));

it("can publish what the page shows after another window took some of it away, and leaves alone what that window added", () => undone(async (tx) => {
  const userId = await person(tx, ["BUYER"]);
  const page = await open(userId);
  page.change({ areas: [place("venice")], budgetMax: 850_000, homeTypes: ["HOME"] });
  await page.save();
  const other = await open(userId);
  other.change({ areas: [], bio: "Close to a park.", budgetMax: null, homeTypes: ["HOME", "CONDO"], mustHaves: ["GARAGE"], timeline: "ASAP" });
  await other.save();

  expect(await page.save(true)).toBeNull();
  const refused = await online(userId);
  expect(refused).toMatchObject({ code: "INVALID", ok: false });
  expect(await page.saveMissing(refused.ok ? [] : lackedIn(refused.errors))).toBeNull();
  expect(await online(userId)).toMatchObject({ ok: true });
  expect(await stored(tx, userId)).toEqual({
    areas: ["venice"], bio: "Close to a park.", budgetMax: 850_000, homeTypes: ["HOME", "CONDO"], mustHaves: ["GARAGE"], niceToHaves: [], status: "ACTIVE", timeline: "ASAP",
  });
}));

it("can take out a place that was closed meanwhile, also after somebody tried to publish with it", () => undone(async (tx) => {
  const userId = await person(tx, ["BUYER"]);
  const page = await open(userId);
  page.change({ areas: [place("avalon"), place("venice")], budgetMax: 850_000, homeTypes: ["HOME"] });
  await page.save();
  await tx.serviceArea.updateMany({ data: { active: false }, where: { slug: "avalon" } });

  const refused = await online(userId);
  expect(refused).toMatchObject({ errors: { areas: "LiberDoor no longer covers Avalon. Remove it or choose another place." }, ok: false });
  // It is there, and wrong. Sending it once more would not help.
  expect(refused.ok || lackedIn(refused.errors)).toEqual([]);
  page.change({ areas: [place("venice")] });
  expect(await page.save()).toBeNull();
  expect(await online(userId)).toMatchObject({ ok: true });
}));
