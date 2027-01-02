import { describe, expect, it } from "vitest";
import { topicsFor } from "../../lib/notification-topics";
import { safeInternalPath } from "../../lib/redirect";
import { mailOf, NOTICES, REPLACES } from "./catalogue";
import { LINES, MAILS } from "./sample";

const ODD = /undefined|null|NaN|\.\.|\s\s|\s$/;

describe("the lines of the bell", () => {
  it.each(LINES)("$type: $title / $body", ({ body, href, title }) => {
    expect(safeInternalPath(href)).toBe(href);
    // Names end with a period themselves, so a title never does.
    expect(title).toMatch(/^[A-Z0-9].*[^.]$/);
    expect(`${title} ${body}|`).not.toMatch(ODD);
    // What stays on the page names an end and not how long there is.
    expect(`${title} ${body}`).not.toMatch(/\b\d+ hours?\b|conversation/i);
  });

  it("say already in the title which home, chat or person they are about, unless there is only one", () => {
    const own = /^(ACCOUNT|ADMIN|BADGE|DOCUMENT|ID|MESSAGE|NAME|PLAN|PROFILE|REPORT|SEARCH|SELLER)_/;
    for (const { title, type } of LINES) if (!own.test(type)) expect(title).toMatch(/118 Grove Ave|Maya|Nora/);
  });
});

it("whoever reported something hears that it was looked at, and not that something was done", () => {
  expect(LINES.filter(({ type }) => type === "REPORT_RESOLVED").map(({ body }) => body)).toEqual([
    "Thank you for telling us.", "Thank you for telling us. Never send money to someone you met here before you have seen the home and a contract is in place.",
  ]);
});

it("a hold reads the same whatever its cause, and says neither whose it is nor why", () => {
  const said = [...LINES.filter(({ type }) => type.startsWith("DEAL_HELD") || type === "DEAL_RESUMED").map(({ body, title }) => `${title} ${body}`),
    ...MAILS.filter(({ kind }) => /^LETTER_(HELD|RESUMED)$/.test(kind)).map(({ subject, text }) => `${subject} ${text}`)];
  expect(said).toHaveLength(6);
  for (const words of said) expect(words).not.toMatch(/seller|buyer|account|profile|verif|review|because|blocked|suspend/i);
});

describe("the mails", () => {
  it.each(MAILS)("$name: $subject / $text", ({ kind, subject, text }) => {
    expect(subject.length).toBeLessThanOrEqual(60);
    expect(subject).toMatch(/^[A-Z0-9].*[^.!]$/);
    expect(text.length).toBeLessThanOrEqual(160);
    if (text) expect(text).toMatch(/[.?]$/);
    expect(`${subject} ${text}|`).not.toMatch(ODD);
    // Others may read a mail. It says until when and never how long, because nobody knows when it is opened.
    // What a plan costs is on the price list, and the law wants it in there.
    expect(`${subject} ${kind.startsWith("PLAN_") ? text.replace("$19", "") : text}`).not.toMatch(/Maya|Nora|Grove|Pasadena|\$|1,?195|first page|funds|\b\d+ (hours?|days?)\b|conversation/i);
    // Twelve of these a week: the text repeats nothing of the line above it.
    expect(text).not.toContain(subject);
    expect(mailOf(kind)!.preference).toMatch(/^email/);
  });
});

it("whoever can switch a mail off finds its switch, also somebody who is only an admin", () => {
  const switches = topicsFor(["ADMIN"]).map(({ topic }) => `email${topic[0]!.toUpperCase()}${topic.slice(1)}`);
  // Everything they can get: the others are about a chat, a home, a profile or a seller account.
  for (const kind of ["ACCOUNT_RESTORED", "ACCOUNT_SUSPENDED", "ADMIN_ADDED", "ADMIN_DAILY", "ADMIN_REPORT", "NAME_CHANGED", "SEARCH_ALERT", "SIGNUP_AGAIN"]) {
    const { always = false, preference } = mailOf(kind)!;
    expect([kind, always || switches.includes(preference)]).toEqual([kind, true]);
  }
});

describe("what takes the place of what", () => {
  it("only ever joins things of one chat, home, badge, search or account", () => {
    const about = (type: string) => (/^(DEAL|HOME_GONE|INVITE|LOI|PRICE|STILL|TOUR)/.test(type) ? "chat" : /^(BADGE|DOCUMENT)/.test(type) ? "badge" : type.split("_")[0]);
    for (const [type, older] of Object.entries(REPLACES)) for (const one of older) expect([type, about(one)]).toEqual([type, about(type)]);
  });

  it("leaves what somebody has to know in any case", () => {
    const gone = new Set<string>(Object.values(REPLACES).flat());
    const stays = Object.keys(NOTICES).filter((type) => !gone.has(type));
    expect(stays).toEqual(expect.arrayContaining(["DEAL_ENDED", "HOME_GONE", "INVITE_ACCEPTED", "LOI_AGREED", "TOUR_CANCELLED"]));
  });
});
