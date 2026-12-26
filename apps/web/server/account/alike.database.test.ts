import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", async () => (await import("./supabase.test-helper")).headersMock);
vi.mock("../supabase", async () => (await import("./supabase.test-helper")).supabaseMock);
vi.mock("@supabase/supabase-js", async () => (await import("./supabase.test-helper")).clientMock);
// Nobody waits here, but how long it would have been is looked at.
vi.mock("./limits", async (original) => ({ ...await original<typeof import("./limits")>(), evenly: vi.fn(async () => undefined) }));

import type { Tx } from "../core/db";
import { form, undone } from "../test/database";
import { correctEmail, resendCode, submitCode, submitForgot, submitLogIn, submitSignUp } from "./actions";
import { evenly } from "./limits";
import { account, browser, freshSupabase, goes, later, supabase } from "./supabase.test-helper";

const PASSWORD = "seven green doors";

const signUp = (email: string) => goes(() => submitSignUp(null, form({ email, name: "Maya Rivera", password: PASSWORD, role: "buyer" })));
const correct = (email: string, from: string) => goes(() => correctEmail(null, form({ email, from })));
const forgot = (email: string) => goes(() => submitForgot(null, form({ email })));
const enterCode = () => goes(() => submitCode(null, form({ code: "00000000" })));
const sendAgain = () => goes(() => resendCode(null, form({})));
const logIn = (email: string) => goes(() => submitLogIn(null, form({ email, password: "a wrong one" })));

/** Nobody has the first one, somebody has the second, and two were signed up with and never confirmed, the last with the password typed here. */
async function everyKind(tx: Tx) {
  await account(tx, { email: "taken.alike@liber.test", password: "another password" });
  await account(tx, { confirmed: false, email: "open.alike@liber.test", password: "another password" });
  await account(tx, { confirmed: false, email: "mine.alike@liber.test", password: PASSWORD });
  return ["free.alike@liber.test", "taken.alike@liber.test", "open.alike@liber.test", "mine.alike@liber.test"];
}

/** Everything a stranger can find out about an address: the answers, the cookies that come with them, and how long each one takes at least. */
async function askAbout(tx: Tx, email: string) {
  const heard: { answer: string; cookies: string[]; seconds: number[] }[] = [];
  const ask = async (who: ReturnType<typeof browser>, act: () => Promise<unknown>) => {
    vi.mocked(evenly).mockClear();
    const before = new Map(who.cookies);
    const answer = JSON.stringify(await who(act)).replace(email, "…");
    const cookies = [...who.cookies].filter(([name, value]) => value !== before.get(name)).map(([name]) => name).sort();
    heard.push({ answer, cookies, seconds: vi.mocked(evenly).mock.calls.map(([, milliseconds]) => milliseconds / 1_000) });
  };
  const [newcomer, corrects, forgets, guesses] = [browser(), browser(), browser(), browser()];
  await ask(newcomer, () => signUp(email));
  await ask(newcomer, enterCode);
  await later(tx);
  await ask(newcomer, sendAgain);
  await corrects(() => signUp(`x.${email}`));
  await ask(corrects, () => correct(email, `x.${email}`));
  await ask(corrects, enterCode);
  await ask(forgets, () => forgot(email));
  await ask(forgets, enterCode);
  await later(tx);
  await ask(forgets, sendAgain);
  await ask(guesses, () => logIn(email));
  return heard;
}

beforeEach(freshSupabase);

describe("whether an address has an account", () => {
  it("is told by no word, no cookie and no time", () => undone(async (tx) => {
    const [free, ...others] = await everyKind(tx);
    const heard = await askAbout(tx, free!);
    // Whoever asks for a mail gets two: what we wait for, and what Supabase's own link would need.
    expect(heard.map(({ cookies }) => cookies.length)).toEqual([2, 0, 2, 2, 0, 2, 0, 2, 0]);
    // As long as Supabase needs for a mail, for a code and for a password.
    expect(heard.map(({ seconds }) => seconds)).toEqual([[1.2], [0.3], [1.2], [1.2], [0.3], [1.2], [0.3], [1.2], [0.5]]);
    for (const email of others) expect(await askAbout(tx, email), email).toEqual(heard);
  }));

  it("is not told when Supabase sends no more mail either: whoever is new hears it first, and then everybody", () => undone(async (tx) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const addresses = await everyKind(tx);
    const waits = browser();
    await waits(() => signUp("waits.alike@liber.test"));
    supabase.noMail = true;
    expect(await browser()(() => signUp("new.alike@liber.test"))).toMatchObject({ code: "RATE_LIMITED", message: "We can't send more email right now. Try again in 5 minutes." });
    const refused = { code: "RATE_LIMITED", message: expect.stringMatching(/^We can't send more email right now\. Try again in \d minutes\.$/) };
    for (const email of addresses) for (const act of [signUp, forgot]) expect(await browser()(() => act(email)), email).toMatchObject(refused);
    for (const email of addresses) expect(await waits(() => correct(email, "waits.alike@liber.test")), email).toMatchObject(refused);
    expect(await waits(sendAgain)).toMatchObject(refused);
    supabase.noMail = false;
    await later(tx, 301);
    expect(await waits(sendAgain)).toMatchObject({ ok: true });
    expect(await browser()(() => signUp("new.alike@liber.test"))).toBe("/signup/verify");
  }));
});
