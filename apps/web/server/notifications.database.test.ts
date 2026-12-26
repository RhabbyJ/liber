import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET as FEED } from "../app/api/notifications/feed/route";
import { PATCH } from "../app/api/notifications/route";
import type { NotificationItem } from "../lib/live";
import type { Tx } from "./core/db";
import { as, person, undone } from "./test/database";

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 24, 12) - minutes * 60_000);
const feed = async (userId: string, query = ""): Promise<{ items: NotificationItem[]; next: string | null }> =>
  (await as(userId, () => FEED(new NextRequest(`http://localhost/api/notifications/feed${query}`)))).json();
const patch = (userId: string, body: unknown) => as(userId, () => PATCH(new NextRequest("http://localhost/api/notifications", {
  body: JSON.stringify(body), headers: { "content-type": "application/json", origin: "http://localhost" }, method: "PATCH",
})));

/** `count` notifications, newest first; three share each minute. Every fifth is unread. */
async function told(tx: Tx, userId: string, count: number, mark: string) {
  await tx.notification.createMany({
    data: Array.from({ length: count }, (_, index) => ({
      body: "", createdAt: at(Math.floor(index / 3)), eventKey: `${mark}${index}`, href: `/messages/${index % 2}`, id: `${mark}-${String(999 - index)}`,
      readAt: index % 5 ? new Date() : null, title: `${index}`, type: index ? "INVITE_MISSED" : "RETIRED_KIND", userId,
    })),
  });
}

describe("the list of notifications", () => {
  it("brings every one once, newest first, also when several arrived in the same moment", () => undone(async (tx) => {
    const [me, other] = [await person(tx, ["BUYER"]), await person(tx, ["BUYER"])];
    await told(tx, me, 65, "mine");
    await told(tx, other, 5, "theirs");
    const seen: NotificationItem[] = [];
    let pages = 0;
    for (let next: string | null = ""; next !== null; pages += 1) {
      const page = await feed(me, next && `?before=${encodeURIComponent(next)}`);
      seen.push(...page.items);
      next = page.next;
    }
    expect(pages).toBe(3);
    expect(seen.map(({ title }) => Number(title))).toEqual(Array.from({ length: 65 }, (_, index) => index));
    expect(seen[0]).toMatchObject({ actionLabel: "Open", createdAt: "2026-12-24T12:00:00.000Z", read: false });

    const unread = await feed(me, "?show=unread");
    expect(unread.next).toBeNull();
    expect(unread.items.map(({ title }) => Number(title))).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60]);
  }));

  it("shows nobody anything of others, whatever position they ask for", () => undone(async (tx) => {
    const [me, other] = [await person(tx, ["BUYER"]), await person(tx, ["BUYER"])];
    await told(tx, other, 40, "theirs");
    const { next } = await feed(other);
    for (const before of [next!, "2999-01-01T00:00:00.000Z_zzz", "nonsense", "' or 1=1 --"]) {
      expect(await feed(me, `?before=${encodeURIComponent(before)}`)).toEqual({ items: [], next: null });
    }
  }));

  it("begins at the top when a position names no time that there is", () => undone(async (tx) => {
    const me = await person(tx, ["BUYER"]);
    await told(tx, me, 3, "mine");
    for (const before of ["2026-02-30T00:00:00.000Z_x", "2026-13-01T00:00:00.000Z_x", "2026-12-24T25:00:00.000Z_x", "2026-12-24T12:00:00.000Z_"]) {
      expect((await feed(me, `?before=${encodeURIComponent(before)}`)).items).toHaveLength(3);
    }
  }));

  it("marks read what is one's own; a foreign and an unknown id get the same answer", () => undone(async (tx) => {
    const [me, other] = [await person(tx, ["BUYER"]), await person(tx, ["BUYER"])];
    await told(tx, me, 11, "mine");
    await told(tx, other, 11, "theirs");
    const unread = (userId: string) => tx.notification.count({ where: { readAt: null, userId } });
    const [foreign, unknown] = [await patch(me, { notificationId: "theirs-999" }), await patch(me, { notificationId: "nothing" })];
    expect([foreign.status, await foreign.json()]).toEqual([unknown.status, await unknown.json()]);
    expect([await unread(me), await unread(other)]).toEqual([3, 3]);

    await patch(me, { notificationId: "mine-999" });
    expect(await unread(me)).toBe(2);
    await patch(me, { hrefs: ["/messages/1"] }); // the page it leads to was opened: only what leads there
    expect(await unread(me)).toBe(1);
    await patch(me, { all: true });
    expect([await unread(me), await unread(other)]).toEqual([0, 3]);
  }));

  it("marks read what leads to a place on the page that is open, and not what leads to one like it", () => undone(async (tx) => {
    const me = await person(tx, ["BUYER"]);
    const hrefs = ["/buyer/badges", "/buyer/badges#funds", "/buyer/badges2", "/buyer/invites"];
    await tx.notification.createMany({ data: hrefs.map((href) => ({ body: "", eventKey: href, href, title: href, type: "BADGE_ENDED", userId: me })) });
    await patch(me, { hrefs: ["/buyer/badges"] });
    expect((await tx.notification.findMany({ orderBy: { href: "asc" }, select: { href: true }, where: { readAt: null, userId: me } })).map(({ href }) => href)).toEqual(["/buyer/badges2", "/buyer/invites"]);
  }));
});
