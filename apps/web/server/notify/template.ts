import { plainSpaces } from "../../lib/format";
import { TOPICS } from "../../lib/notification-topics";
import { mailOf, type MailKind } from "./catalogue";
import { topicOf } from "./preferences";
import type { OutgoingMail } from "./sender";
import { unsubscribeToken } from "./unsubscribe";

/** One thing to tell, as it lies in the queue. */
export type Told = { createdAt: Date; href: string; kind: MailKind; subject: string; text: string; userId: string };
type Link = { address: string; words: string };
type Content = { button: Link | null; more: number; origin: string; others: Link[]; second: Link | null; subject: string; text: string; ways: Link[]; why: string };

/** So many others are named under the first one. The rest is only counted. */
const NAMED = 5;

/**
 * One mail in LiberDoor's look, as HTML and as plain text: the first thing in full, others for the same person under the same
 * switch as links below it. The same things always give the same mail, whenever it is written: Resend takes a second
 * attempt with other content for an error.
 */
export function composeMail([first, ...others]: [Told, ...Told[]], { origin, replyTo, to }: { origin: string; replyTo?: string; to: string }): OutgoingMail {
  const { action, always, preference, replies, second } = mailOf(first.kind)!;
  const topic = topicOf(preference);
  const token = always ? null : unsubscribeToken(first.userId, topic, first.createdAt);
  const link = (href: string, words: string) => ({ address: onLiber(href, origin), words });
  const content: Content = {
    button: action ? link(first.href, action) : null,
    more: Math.max(0, others.length - NAMED),
    origin,
    others: others.slice(0, NAMED).map(({ href, subject }) => link(href, subject)),
    second: second ? link(second.href, second.action) : null,
    subject: first.subject,
    text: [first.text, replyTo && replies].filter(Boolean).join(" "),
    ways: token
      ? [{ address: `${origin}/unsubscribe?t=${token}`, words: "Unsubscribe" }, { address: `${origin}/account#notifications`, words: "Email settings" }]
      : [],
    why: always ? "This is about your account itself, so it is always sent." : `You get this because emails about ${TOPICS[topic].about} are on.`,
  };
  return {
    // The second line lets a mail program unsubscribe by itself, in one press (RFC 8058).
    headers: token ? { "List-Unsubscribe": `<${origin}/api/unsubscribe?t=${token}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : {},
    html: html(content),
    subject: plainSpaces(others.length ? `${first.subject} (+${others.length} more)` : first.subject),
    text: plainSpaces(plain(content)),
    to,
  };
}

function onLiber(href: string, origin: string) {
  const address = new URL(href, origin);
  if (address.origin !== origin) throw new Error("A mail may only lead to LiberDoor.");
  return address.href;
}

const written = ({ address, words }: Link) => `${words}: ${address}`;

function plain({ button, more, others, second, subject, text, ways, why }: Content) {
  return [
    subject,
    text,
    [button, second].flatMap((link) => (link ? [written(link)] : [])).join("\n"),
    others.length ? ["Also new", ...others.map(written), ...(more ? [`And ${more} more on LiberDoor.`] : [])].join("\n") : "",
    ["--", why, ...ways.map(written)].join("\n"),
  ].filter(Boolean).join("\n\n");
}

const escape = (text: string) => text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);
const words = (text: string) => escape(text).replaceAll("\u00a0", "&nbsp;");

const FONT = "font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
/** Keeps mail programs from adding the footer to the line they show in the inbox. */
const PADDING = "&#847;&zwnj;&nbsp;".repeat(80);

/** Tables and styles on the elements, because that is what mail programs understand. The classes are for dark mode and phones. */
function html({ button, more, origin, others, second, subject, text, ways, why }: Content) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no">
<title>${escape(subject)}</title>
<style>
:root{color-scheme:light dark}
@media (prefers-color-scheme:dark){
.page{background:#16161a!important}
.card{background:#212127!important;border-color:#34343d!important}
.line{border-color:#34343d!important}
.ink{color:#f3f3f6!important}
.soft{color:#c6c6ce!important}
.meta,.meta a{color:#a3a3ad!important}
.button{background:#91e66a!important;color:#103d29!important}
}
@media (max-width:480px){
.outer{padding:0!important}
.card{border-left:0!important;border-radius:0!important;border-right:0!important;border-top:0!important;padding:28px 20px 32px!important}
.button{display:block!important;text-align:center!important}
.foot{padding:20px!important}
}
</style>
</head>
<body class="page" style="background:#f6f6f8;margin:0;padding:0;-webkit-text-size-adjust:100%">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden">${escape(text)}${PADDING}</div>
<table class="page" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f6f6f8">
<tr><td class="outer" align="center" style="padding:32px 16px">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;width:100%">
<tr><td class="card" style="background:#ffffff;border:1px solid #ebebef;border-radius:16px;padding:32px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="32" height="32" valign="middle" style="background:#103d29;border-radius:8px"><img src="${escape(origin)}/images/icons/icon-192.png" width="32" height="32" alt="" style="border:0;border-radius:8px;display:block"></td>
<td class="ink" style="${FONT};color:#111116;font-size:22px;font-weight:800;letter-spacing:-0.03em;line-height:32px;padding-left:10px">LiberDoor</td>
</tr></table>
<h1 class="ink" style="${FONT};color:#111116;font-size:24px;font-weight:800;letter-spacing:-0.02em;line-height:32px;margin:28px 0 0;text-wrap:balance">${words(subject)}</h1>
${text ? `<p class="soft" style="${FONT};color:#4f4f59;font-size:16px;line-height:24px;margin:8px 0 0">${words(text)}</p>` : ""}
${button ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding-top:24px">
<a class="button" href="${escape(button.address)}" style="${FONT};background:#103d29;border-radius:12px;color:#ffffff;display:inline-block;font-size:16px;font-weight:700;line-height:24px;padding:12px 24px;text-decoration:none">${escape(button.words)}</a>
</td></tr></table>` : ""}
${second ? `<p style="margin:8px 0 0">${link(second)}</p>` : ""}
${others.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:28px"><tr><td class="line" style="border-top:1px solid #ebebef;padding-top:20px">
<h2 class="ink" style="${FONT};color:#111116;font-size:16px;font-weight:700;line-height:24px;margin:0">Also new</h2>
${others.map((other) => `<p style="margin:0">${link(other)}</p>`).join("\n")}
${more ? `<p class="soft" style="${FONT};color:#4f4f59;font-size:16px;line-height:24px;margin:10px 0 0">And ${more} more on LiberDoor.</p>` : ""}
</td></tr></table>` : ""}
</td></tr>
<tr><td class="foot meta" style="${FONT};color:#696974;font-size:13px;line-height:20px;padding:20px 32px">
${escape(why)}${ways.map(({ address, words }, index) => `${index ? " &middot; " : "<br>"}<a href="${escape(address)}" style="color:#696974;text-decoration:underline">${escape(words)}</a>`).join("")}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

/** A line of its own, high enough for a finger. */
const link = ({ address, words: name }: Link) =>
  `<a class="ink" href="${escape(address)}" style="${FONT};color:#111116;display:inline-block;font-size:16px;font-weight:600;line-height:24px;padding:10px 0;text-decoration:underline;text-decoration-color:#5bb43f;text-decoration-thickness:2px;text-underline-offset:4px">${words(name)}</a>`;
