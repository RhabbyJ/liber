import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET, POST } from "../../app/api/unsubscribe/route";
import type { ActionResult } from "../../lib/action-result";
import type { Tx } from "../core/db";
import { as, form, person, undone } from "../test/database";
import { saveEmailPreference, saveLinkedPreference } from "./actions";
import { emailPreferences } from "./preferences";
import { linkedPreference, readUnsubscribeToken, unsubscribeToken } from "./unsubscribe";

const DAY = 86_400_000;
const ALL_ON = { account: true, admin: true, invites: true, letters: true, messages: true, searches: true, tours: true };
const address = (token: string) => new NextRequest(`http://localhost/api/unsubscribe?t=${encodeURIComponent(token)}`, { method: "POST" });
const press = (token: string, on: boolean) => saveLinkedPreference(null, form({ on: String(on), t: token }));
const link = async (tx: Tx) => {
  const userId = await person(tx, ["BUYER"]);
  return { token: unsubscribeToken(userId, "invites", new Date()), userId };
};

describe("the switches in the account", () => {
  it("are all on until somebody says otherwise, and change one at a time", () => undone(async (tx) => {
    const [userId, other] = [await person(tx, ["BUYER"]), await person(tx, ["BUYER"])];
    expect(await emailPreferences(userId)).toEqual(ALL_ON);
    const set = (topic: string, on: boolean | string) => as(userId, () => saveEmailPreference(null, form({ on: String(on), topic })));
    expect(await set("invites", false)).toMatchObject({ message: "Saved", ok: true });
    expect(await set("tours", false)).toMatchObject({ ok: true });
    expect(await set("invites", true)).toMatchObject({ ok: true });
    expect(await emailPreferences(userId)).toEqual({ ...ALL_ON, tours: false });
    expect(await emailPreferences(other)).toEqual(ALL_ON);
    for (const refused of [await set("userId", false), await set("invites", "maybe")]) expect(refused).toMatchObject({ code: "INVALID", ok: false });
    expect(await saveEmailPreference(null, form({ on: "false", topic: "invites" }))).toMatchObject({ code: "SIGNED_OUT", ok: false });
  }));
});

describe("the link in a mail", () => {
  it("turns that kind of mail off and on again without a login, and nothing else", () => undone(async (tx) => {
    const { token, userId } = await link(tx);
    expect(await linkedPreference(token)).toEqual({ on: true, topic: "invites", userId });
    expect(await press(token, false)).toEqual({ ok: true });
    expect(await emailPreferences(userId)).toEqual({ ...ALL_ON, invites: false });
    expect(await press(token, true)).toEqual({ ok: true });
    expect(await emailPreferences(userId)).toEqual(ALL_ON);
  }));

  it("works in one press from the mail program, twice too, but never by just being opened", () => undone(async (tx) => {
    const { token, userId } = await link(tx);
    const opened = GET(address(token));
    expect(opened.status).toBe(303);
    expect(opened.headers.get("location")).toBe(`/unsubscribe?t=${token}`);
    expect((await emailPreferences(userId)).invites).toBe(true);
    for (let times = 0; times < 2; times += 1) expect((await POST(address(token))).status).toBe(200);
    expect((await emailPreferences(userId)).invites).toBe(false);
  }));

  it("says the same about a forged, a damaged, an old one and one of a deleted account", () => undone(async (tx) => {
    const { token, userId } = await link(tx);
    const flipped = `${token.slice(0, -2)}${token.at(-2) === "A" ? "B" : "A"}${token.at(-1)}`;
    const old = unsubscribeToken(userId, "invites", new Date(Date.now() - 91 * DAY));
    const gone = unsubscribeToken("3f0c7a52-2f0e-4a51-9a57-0d8f3a1f5c10", "invites", new Date());
    const answers: (ActionResult<undefined> | string)[] = [];
    for (const bad of ["", "nonsense", flipped, token.slice(0, -4), old, gone, "a".repeat(5_000)]) {
      answers.push(await press(bad, false), JSON.stringify([(await POST(address(bad))).status, await (await POST(address(bad))).json()]));
    }
    expect(new Set(answers.map((each) => JSON.stringify(each))).size).toBe(2); // one for the page, one for the address
    expect(answers[0]).toMatchObject({ message: "This link no longer works.", ok: false });
    expect(await emailPreferences(userId)).toEqual(ALL_ON);
  }));

  it("names nobody and nothing to whoever sees it, and holds for 90 days", () => {
    const [userId, now] = ["3f0c7a52-2f0e-4a51-9a57-0d8f3a1f5c10", new Date("2026-12-24T12:00:00Z")];
    const token = unsubscribeToken(userId, "letters", now);
    expect(Buffer.from(token, "base64url").toString("latin1")).not.toMatch(/letters|3f0c/);
    expect(readUnsubscribeToken(token, new Date(now.getTime() + 90 * DAY))).toEqual({ topic: "letters", userId });
    expect(readUnsubscribeToken(token, new Date(now.getTime() + 91 * DAY))).toBeNull();
    // The same mail tried again is the same mail, and another person's or topic's link is another one.
    expect(unsubscribeToken(userId, "letters", new Date(now.getTime() + 3_600_000))).toBe(token);
    expect(new Set([token, unsubscribeToken(userId, "tours", now), unsubscribeToken(userId.replace("3f", "4f"), "letters", now)]).size).toBe(3);
  });
});
