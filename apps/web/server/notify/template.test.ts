import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@liber/db", () => ({ prisma: {} }));

import { date, dateTime } from "../../lib/format";
import { MAIL_KINDS, mailOf, mailWords, type MailKind } from "./catalogue";
import { composeMail, type Told } from "./template";
import { readUnsubscribeToken } from "./unsubscribe";

const origin = "https://liber.example";
const userId = "3f0c7a52-2f0e-4a51-9a57-0d8f3a1f5c10";
const to = "maya@people.local";
const told = (kind: MailKind, other: Partial<Told> = {}): Told =>
  ({ createdAt: new Date("2026-12-24T10:00:00Z"), href: "/buyer/invites/1?from=mail&x=1", kind, userId, ...mailWords(kind, { replyBy: "Sat, Dec 26, 11:00 AM PT" }), ...other });
const invited = told("INVITE_RECEIVED");

beforeEach(() => vi.stubEnv("AUTH_RATE_LIMIT_PEPPER", "a pepper only for tests, 32 long"));
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

describe("a mail", () => {
  it("is the same mail whenever it is written, because a second attempt must be", () => {
    vi.useFakeTimers({ now: new Date("2026-12-24T10:01:00Z") });
    const first = composeMail([invited], { origin, to });
    vi.setSystemTime(new Date("2026-12-26T09:00:00Z"));
    expect(composeMail([invited], { origin, to })).toEqual(first);
  });

  it("has one button, to the thing itself, and says why it came and how to stop it", () => {
    const mail = composeMail([invited], { origin, to });
    expect(mail.subject).toBe("A seller invited you to see their home");
    expect(mail.html.match(/class="button"/g)).toHaveLength(1);
    expect(mail.html).toContain(`href="https://liber.example/buyer/invites/1?from=mail&#38;x=1"`);
    expect(mail.text.startsWith("A seller invited you to see their home\n\nReply by Sat, Dec 26, 11:00 AM PT.\n\nView invite: https://liber.example/buyer/invites/1?from=mail&x=1\n\n--\n")).toBe(true);
    for (const version of [mail.html, mail.text]) {
      expect(version).toContain("You get this because emails about invites are on.");
      expect(version).toContain("https://liber.example/account#notifications");
      expect(version).not.toContain("Also new");
    }
    const [, visible] = /https:\/\/liber\.example\/unsubscribe\?t=([\w-]+)/.exec(mail.text)!;
    expect(mail.headers).toEqual({ "List-Unsubscribe": `<https://liber.example/api/unsubscribe?t=${visible}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
    expect(readUnsubscribeToken(visible, invited.createdAt)).toEqual({ topic: "invites", userId });
  });

  it("about several things tells the first in full and links the others", () => {
    const others = [told("INVITE_ACCEPTED", { href: "/messages/1" }), told("INVITE_DECLINED", { href: "/messages/2" })];
    const mail = composeMail([invited, ...others], { origin, to });
    expect(mail.subject).toBe("A seller invited you to see their home (+2 more)");
    expect(mail.html.match(/class="button"/g)).toHaveLength(1);
    expect(mail.text).toContain("\n\nAlso new\nA buyer accepted your invite: https://liber.example/messages/1\nA buyer declined your invite: https://liber.example/messages/2\n\n--\n");
    for (const version of [mail.html, mail.text]) expect(version).not.toContain("more on LiberDoor");
  });

  it("does not become a long list, and says how many it leaves out", () => {
    const others = Array.from({ length: 9 }, (_, index) => told("INVITE_DECLINED", { href: `/messages/${index}` }));
    const mail = composeMail([invited, ...others], { origin, to });
    expect(mail.subject).toBe("A seller invited you to see their home (+9 more)");
    expect(mail.text.match(/A buyer declined your invite/g)).toHaveLength(5);
    for (const version of [mail.html, mail.text]) expect(version).toContain("And 4 more on LiberDoor.");
  });

  it("does not tear a day or a time of day apart at the end of a line, and has ordinary spaces where no line is broken", () => {
    const when = dateTime("2026-12-26T19:00:00Z");
    const { html, text } = composeMail([told("TOUR_CANCELLED", mailWords("TOUR_CANCELLED", { when })), told("TOUR_REMINDER", mailWords("TOUR_REMINDER", { when }))], { origin, to });
    expect(html).toContain("It was planned for Sat,&nbsp;Dec&nbsp;26 at 11:00&nbsp;AM&nbsp;PT.</p>");
    expect(html).toContain("Your tour is on Sat,&nbsp;Dec&nbsp;26 at 11:00&nbsp;AM&nbsp;PT</a>");
    expect(text).toContain("It was planned for Sat, Dec 26 at 11:00 AM PT.");
    expect(composeMail([told("BADGE_EXPIRING", { subject: `One of your badges expires on ${date("2027-01-07T19:00:00Z")}` })], { origin, to })).toMatchObject({
      html: expect.stringContaining("expires on Jan&nbsp;7,&nbsp;2027</h1>"), subject: "One of your badges expires on Jan 7, 2027",
    });
  });

  it("without anything to add to its subject has no empty line", () => {
    const mail = composeMail([told("LOI_DECLINED")], { origin, to });
    expect(mail.text.startsWith("Your letter of intent was declined\n\nOpen LOI: ")).toBe(true);
    expect(mail.html).not.toMatch(/<p[^>]*><\/p>/);
  });

  it("to somebody who has an account already offers both ways in", () => {
    const { html, text } = composeMail([told("SIGNUP_AGAIN", { href: "/login" })], { origin, to });
    expect(text).toContain("Log in: https://liber.example/login\nSet a new password: https://liber.example/forgot-password");
    expect(html.match(/class="button"/g)).toHaveLength(1);
    expect(html).toContain(`href="https://liber.example/forgot-password"`);
  });

  it("about the account itself offers no switch that would not be obeyed", () => {
    for (const kind of MAIL_KINDS.filter((one) => mailOf(one)!.always)) {
      const mail = composeMail([told(kind)], { origin, to });
      expect(mail.headers).toEqual({});
      expect(`${mail.html} ${mail.text}`).not.toMatch(/unsubscribe/i);
      expect(mail.text).toContain("it is always sent.");
    }
  });

  it("asks for a reply only when somebody reads it", () => {
    const suspended = told("ACCOUNT_SUSPENDED");
    expect(composeMail([suspended], { origin, to }).text).not.toContain("Reply");
    expect(composeMail([suspended], { origin, replyTo: "help@liber.example", to }).text).toContain("You can't log in for now. Reply to this email if you think this is a mistake.");
    expect(composeMail([suspended], { origin, to }).html).not.toContain(`class="button"`);
  });

  it("never leads anywhere but to LiberDoor", () => {
    for (const href of ["https://evil.example/", "//evil.example/", "/\\evil.example", "javascript:alert(1)"]) {
      expect(() => composeMail([told("INVITE_RECEIVED", { href })], { origin, to })).toThrow("A mail may only lead to LiberDoor.");
      expect(() => composeMail([invited, told("INVITE_DECLINED", { href })], { origin, to })).toThrow("A mail may only lead to LiberDoor.");
    }
  });

  it.each(MAIL_KINDS)("%s leads on, and says nothing about whom it goes to", (kind) => {
    const mail = composeMail([told(kind)], { origin, to });
    const { action } = mailOf(kind)!;
    if (action) expect(mail.text).toContain(`${action}: https://liber.example/`);
    expect(`${mail.html} ${mail.text}`).not.toMatch(/maya|3f0c7a52/i);
  });
});
