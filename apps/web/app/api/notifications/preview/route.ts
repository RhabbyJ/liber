import type { NextRequest } from "next/server";
import { privateJson } from "../../../../server/core/route";
import { MAILS } from "../../../../server/notify/sample";
import { composeMail } from "../../../../server/notify/template";
import { getSessionUser } from "../../../../server/session";

const NOBODY = "00000000-0000-0000-0000-000000000000";
const page = (body: string, type = "text/html") => new Response(body, { headers: { "Cache-Control": "private, no-store", "Content-Type": `${type}; charset=utf-8` } });

/** Every mail as it goes out to you, to look at while developing: /api/notifications/preview, then ?mail=…, again for a mail about several things, and &as=text. */
export async function GET({ nextUrl }: NextRequest) {
  if (process.env.NODE_ENV !== "development") return privateJson({ code: "NOT_FOUND", error: "This is no longer available." }, 404);
  const told = { createdAt: new Date(), href: "/notifications", userId: (await getSessionUser())?.id ?? NOBODY };
  const [first, ...others] = nextUrl.searchParams.getAll("mail").flatMap((name) => MAILS.filter((mail) => mail.name === name)).map((mail) => ({ ...told, ...mail }));
  if (!first) {
    return page(`<!doctype html><html lang="en"><title>Mails</title><h1>Mails</h1><ul>${
      MAILS.map(({ name, subject }) => `<li><a href="?mail=${name}">${subject}</a> (<a href="?mail=${name}&amp;as=text">text</a>)</li>`).join("")}</ul></html>`);
  }
  const mail = composeMail([first, ...others], { origin: nextUrl.origin, replyTo: "help@liber.test", to: "you@example.com" });
  return nextUrl.searchParams.get("as") === "text" ? page(mail.text, "text/plain") : page(mail.html);
}
