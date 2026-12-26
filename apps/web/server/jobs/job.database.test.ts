import { describe, expect, it } from "vitest";
import type { Tx } from "../core/db";
import { person, undone } from "../test/database";
import { eachDue, repeat } from "./job";

const soon = () => Date.now() + 10_000;

/** Somebody with these unread lines, and a job that reads them one by one: the earliest first. */
async function reader(tx: Tx, titles: string[], work: (title: string) => unknown) {
  const userId = await person(tx, ["BUYER"]);
  for (const [index, title] of titles.entries()) await tx.notification.create({ data: { body: "", createdAt: new Date(Date.now() + index), title, type: "TEST", userId } });
  const run = (deadline = soon()) => eachDue(deadline,
    (inner, skip) => inner.notification.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, title: true }, take: 1, where: { id: { notIn: skip }, readAt: null, userId } }),
    async (inner, { id, title }) => {
      await inner.notification.update({ data: { readAt: new Date() }, where: { id } });
      return work(title);
    });
  const unread = async () => (await tx.notification.findMany({ orderBy: { createdAt: "asc" }, select: { title: true }, where: { readAt: null, userId } })).map(({ title }) => title);
  return { run, unread };
}

describe("whatever is due", () => {
  it("is done one by one, and what fails is undone alone and holds up nobody", () => undone(async (tx) => {
    let broken = true;
    const { run, unread } = await reader(tx, ["one", "two", "three", "four"], (title) => {
      if (broken && title !== "one" && title !== "four") throw new Error(`No ${title}.`);
    });
    await expect(run()).rejects.toThrow("No two.");
    expect(await unread()).toEqual(["two", "three"]);
    broken = false;
    expect(await run()).toBe(2);
    expect(await run()).toBe(0);
  }));

  it("leaves out what turns out to need nothing, and does not count it", () => undone(async (tx) => {
    const { run } = await reader(tx, ["one", "two", "three"], (title) => title !== "two");
    expect(await run()).toBe(2);
  }));

  it("waits for the next run once the time is up", () => undone(async (tx) => {
    const { run, unread } = await reader(tx, ["one"], () => undefined);
    expect(await run(Date.now() - 1)).toBe(0);
    expect(await unread()).toEqual(["one"]);
  }));
});

it("goes on batch after batch while they are full", async () => {
  const batches = [10, 10, 3, 10];
  expect(await repeat(soon(), 10, async () => batches.shift()!)).toBe(23);
  expect(await repeat(Date.now() - 1, 10, async () => batches.shift()!)).toBe(0);
});
