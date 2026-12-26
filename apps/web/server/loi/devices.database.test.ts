import type { LoiTerms } from "@liber/validators";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { keepDraft } from "../../components/loi/draft-keeper";
import type { Tx } from "../core/db";
import { as, form, undone } from "../test/database";
import { discardLoi, sendLoi } from "./actions";
import { putDraft, sentLetter, submit } from "./letters.test-helper";
import { readExchange } from "./read";
import { threadOf } from "./thread";

// One letter on two devices, each with the editor's own keeper, and the server behind them. What stands on the screen is
// what goes out, or nothing goes out. Every letter here begins with $1,100,000 and 30 days.

/** Opens the letter on a device of this person. */
async function open(userId: string, letterId: string) {
  const page = async () => {
    const { letterId: newest, role, sequence, writing } = await readExchange(userId, letterId);
    const { base, terms, version } = writing!;
    return { base, letterId: newest, role, sequence, terms, version };
  };
  const source = await page();
  const keeper = keepDraft(source, () => {}, (_, init) => putDraft(userId, source.letterId, String(init!.body)));
  let attempts = 0;
  return {
    /** How often the letter was put to the server. Each time is a wait. */
    attempts: () => attempts,
    discard: () => keeper.discard(() => as(userId, () => discardLoi(null, form({ letterId })))),
    readAgain: async () => { keeper.follow(await page()); },
    settle: keeper.settle,
    shows: () => { const { terms: { closingDays, price } } = keeper.view(); return [price, closingDays]; },
    submit: () => keeper.submit((version) => {
      attempts += 1;
      return as(userId, () => sendLoi(null, form({ actionId: randomUUID(), letterId: source.letterId, sequence: source.sequence, version })));
    }),
    view: keeper.view,
    write: (change: Partial<LoiTerms>) => { keeper.change({ ...keeper.view().terms, ...change }); return keeper.save(); },
  };
}

/** What the other person has got so far, the newest last. */
const got = async (tx: Tx, userId: string, letterId: string) => (await threadOf(tx, userId, { letterId })).versions.map(({ terms: { closingDays, price } }) => [price, closingDays]);

it("asks which one counts when it was thrown away and begun again on the phone, and sends nothing meanwhile", () => undone(async (tx) => {
  const { buyerId, letterId, sellerId } = await sentLetter(tx);
  const computer = await open(sellerId, letterId);
  await computer.write({ price: 120_000_000 });
  const phone = await open(sellerId, letterId);
  await phone.discard();
  await phone.write({ closingDays: 60 });

  expect(await computer.submit()).toMatchObject({ code: "DRAFT_CHANGED", ok: false });
  expect([computer.shows(), computer.view().elsewhere]).toMatchObject([[120_000_000, 30], { terms: { closingDays: 60, price: 110_000_000 } }]);
  expect(await got(tx, buyerId, letterId)).toEqual([[110_000_000, 30]]);
  computer.settle("here");
  expect(await computer.submit()).toMatchObject({ ok: true });
  expect((await got(tx, buyerId, letterId)).at(-1)).toEqual([120_000_000, 30]);
}));

it("shows what was begun again on the phone once the page is read again, and sends that", () => undone(async (tx) => {
  const { buyerId, letterId, sellerId } = await sentLetter(tx);
  const computer = await open(sellerId, letterId);
  await computer.write({ price: 120_000_000 });
  const phone = await open(sellerId, letterId);
  await phone.discard();
  await phone.write({ closingDays: 60 });
  await computer.readAgain();

  expect(computer.shows()).toEqual([110_000_000, 60]);
  expect(await computer.submit()).toMatchObject({ ok: true });
  expect((await got(tx, buyerId, letterId)).at(-1)).toEqual([110_000_000, 60]);
}));

it("sends what stands here when the phone has only thrown it away", () => undone(async (tx) => {
  const { buyerId, letterId, sellerId } = await sentLetter(tx);
  const computer = await open(sellerId, letterId);
  await computer.write({ price: 120_000_000 });
  await (await open(sellerId, letterId)).discard();
  await computer.readAgain();

  expect(computer.shows()).toEqual([120_000_000, 30]);
  expect(await computer.submit()).toMatchObject({ ok: true });
  expect((await got(tx, buyerId, letterId)).at(-1)).toEqual([120_000_000, 30]);
}));

it("shows the newer words of the phone, however often something was saved here before it was thrown away", () => undone(async (tx) => {
  const { buyerId, letterId, sellerId } = await sentLetter(tx);
  const computer = await open(sellerId, letterId);
  for (const closingDays of [31, 32, 33, 34, 35]) await computer.write({ closingDays });
  await computer.discard();
  await computer.write({ closingDays: 40 });
  await (await open(sellerId, letterId)).write({ closingDays: 50 });
  await computer.readAgain();

  expect(computer.shows()).toEqual([110_000_000, 50]);
  expect(await computer.submit()).toMatchObject({ ok: true });
  expect((await got(tx, buyerId, letterId)).at(-1)).toEqual([110_000_000, 50]);
}));

it("sends what was begun for an older version on top of the newest, as the page shows it", () => undone(async (tx) => {
  const { buyerId, letterId, sellerId } = await sentLetter(tx);
  await (await open(buyerId, letterId)).write({ price: 112_000_000 });
  await submit(tx, sellerId, letterId, { closingDays: 45 });
  const later = await open(buyerId, letterId);

  expect(later.shows()).toEqual([112_000_000, 45]);
  expect([await later.submit(), later.attempts()]).toMatchObject([{ ok: true }, 1]);
  expect((await got(tx, sellerId, letterId)).at(-1)).toEqual([112_000_000, 45]);
}));
