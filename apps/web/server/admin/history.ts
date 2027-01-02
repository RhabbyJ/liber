import { prisma, Prisma } from "@liber/db";
import { BADGES, BUYER_DOCUMENTS, HOME_DOCUMENTS, labelOf, REPORT_STEPS, valuesOf } from "@liber/validators";
import type { HistoryKind, HistoryQuery } from "../../lib/admin-history";
import { dealsText } from "../../lib/admin-text";
import { countOf, date, listOf, money } from "../../lib/format";
import { homeName } from "../homes/facts";
import { documentRule } from "../verification/badges";
import { isForOthers } from "./decided";
import { accountName } from "./names";
import { whatFor } from "./reports";
import { meantBy } from "./search";

export const HISTORY_ROWS = 50;

type Details = Record<string, unknown>;
/** `clock`: nobody pressed anything. */
type Rule = { clock?: true; kind: HistoryKind; text: string | ((details: Details) => string) };
/** What it was done to, with the way there when there is a page about it. */
type Thing = { href: string | null; name: string };
/** One sentence: `by` `before` `it` `after`. */
export type HistoryEntry = { after: string; at: string; before: string; by: Thing; id: string; it: Thing | null; note: string | null };

const numberOf = (value: unknown) => (typeof value === "number" ? value : 0);
/** The entries with `ended` are from before 2026-12-24. They counted invites and chats together. */
function ended({ chats, ended: both, invites }: Details) {
  const what = both ? countOf(numberOf(both), "chat or invite", "chats or invites") : dealsText({ chats: numberOf(chats), invites: numberOf(invites) });
  return what ? ` and ended ${what}` : "";
}
const until = ({ covers, validUntil }: Details) =>
  [typeof covers === "number" ? `up to ${money(covers)}` : "", typeof validUntil === "string" ? `until ${date(`${validUntil}T12:00:00Z`)}` : ""].filter(Boolean).join(" ");
const steps = ({ steps: taken }: Details) => whatFor(valuesOf(REPORT_STEPS).filter((step) => Array.isArray(taken) && taken.includes(step)));
const cleared = ({ badges, homes, sellers }: Details) => listOf(
  ([[homes, "test home"], [badges, "test badge"], [sellers, "seller approval"]] as const).flatMap(([count, what]) => (typeof count === "number" && count > 0 ? [countOf(count, what)] : [])),
);

const planName = ({ plan }: Details) => (plan === "PRO" ? "Pro" : "Plus");

/** Entries from before 2026-12-24 do not say it: those were only written when the role was given. */
const fromTesting = ({ admin = true, seller }: Details) => `got ${listOf([...(admin ? ["the admin role"] : []), ...(seller ? ["seller access"] : [])])} from testing mode`;

/**
 * What every entry says, "{it}" being the thing. The names with an underscore are from before 2026-12 and still in the
 * records. Whatever is missing here shows under "Everything else" by its bare name.
 */
const RULES: Record<string, Rule> = {
  "admin.added": { kind: "people", text: "made {it} an admin" },
  "admin.code_added": { kind: "people", text: "set up their login code" },
  "admin.code_reset": { kind: "people", text: "reset the login code of {it}" },
  "identity.checked": { kind: "people", text: "checked the ID of {it}" },
  "admin.kept": { kind: "people", text: ({ self }) => (self ? "stayed an admin after testing mode" : "kept {it} as an admin") },
  "admin.removed": { kind: "people", text: "took the admin role from {it}" },
  "badge.date_changed": { kind: "documents", text: (details) => (until(details) ? `changed {it}, which counts ${until(details)} now` : "changed until when {it} counts") },
  "badge.ended": { kind: "documents", text: ({ again }) => (again ? "ended {it}, and its document waits for a decision again" : "ended {it}") },
  "buyers.day_limit_reached": { kind: "people", text: "opened as many buyer profiles as one day allows" },
  "deal.ended": { kind: "people", text: "ended {it}" },
  "document.approved": { kind: "documents", text: (details) => (until(details) ? `approved {it}, which counts ${until(details)}` : "approved {it}") },
  "document.opened": { kind: "opened", text: "opened {it}" },
  "document.rejected": { kind: "documents", text: "rejected {it}" },
  "email.retried": { kind: "other", text: ({ emails }) => `sent ${countOf(numberOf(emails), "email")} again` },
  "home.approval_ended": { kind: "homes", text: ({ again }) => (again ? "took back the approval of {it}, which waits for a decision again" : "took back the approval of {it}") },
  "home.approved": { kind: "homes", text: "verified {it}" },
  "home.matched": { clock: true, kind: "homes", text: "verified {it}: the seller's checked ID names the owner in county records" },
  "home.rejected": { kind: "homes", text: "rejected {it}" },
  "home.test_approved": { kind: "homes", text: "opened {it} as a test home" },
  "home.test_ended": { kind: "homes", text: "ended the test approval of {it}" },
  "person.closed": { kind: "people", text: "closed their own account" },
  "person.erased": { clock: true, kind: "people", text: "deleted a closed account for good, with its profile, homes and papers" },
  "person.renamed": { kind: "people", text: ({ to }) => `changed the name of {it} to ${typeof to === "string" ? to : "another one"}` },
  "person.restored": { kind: "people", text: "restored {it}" },
  "person.side_added": { kind: "people", text: ({ side }) => `started ${side === "SELLER" ? "selling" : "buying"}, too` },
  "person.suspended": { kind: "people", text: (details) => `suspended {it}${ended(details)}` },
  "plan.changed": { kind: "people", text: (details) => `changed to the ${planName(details)} plan` },
  "plan.ended": { clock: true, kind: "people", text: (details) => `ended the ${planName(details)} plan of {it}` },
  "plan.started": { kind: "people", text: (details) => `started the ${planName(details)} plan` },
  "profile.hidden": { kind: "people", text: ({ again }) => (again ? "kept {it} hidden" : "hid {it}") },
  "profile.shown": { kind: "people", text: "made {it} visible again" },
  "report.acted": { kind: "reports", text: (details) => (steps(details) ? `${steps(details)} after {it}` : "acted on {it}") },
  "report.dismissed": { kind: "reports", text: ({ shown }) => (shown ? `dismissed {it} and showed the ${shown === "profile" ? "profile" : "message"} again` : "dismissed {it}") },
  "report.message_shown": { kind: "reports", text: "showed the message again after {it}" },
  "seller.approved": { kind: "people", text: "approved {it} as a seller" },
  "seller.asked_again": { kind: "people", text: "asked for seller access again" },
  "seller.opened": { clock: true, kind: "people", text: "opened seller access for {it} with their first verified home" },
  "seller.rejected": { kind: "people", text: "rejected {it} as a seller" },
  "seller.restored": { kind: "people", text: "gave {it} the seller access back" },
  "seller.reopened": { kind: "people", text: "took the approval of {it} back, to decide it again" },
  "seller.suspended": { kind: "people", text: "put the seller access of {it} on hold" },
  "testing_mode.access_granted": { kind: "people", text: fromTesting },
  "testing_mode.cleared": { clock: true, kind: "homes", text: (details) => `took back what testing mode gave: ${cleared(details)}` },

  admin_role_preview_self_grant: { kind: "people", text: fromTesting },
  admin_withdraw_invite: { kind: "people", text: "ended {it}" },
  document_accessed: { kind: "opened", text: "opened {it}" },
  grant_badge: { kind: "documents", text: "gave a badge to {it}" },
  hide_buyer_profile: { kind: "people", text: "hid {it}" },
  message_report_resolved: { kind: "reports", text: ({ status }) => (status === "DISMISSED" ? "dismissed {it}" : "acted on {it}") },
  property_synthetic_test_approval: { kind: "homes", text: "opened {it} as a test home" },
  property_synthetic_test_revocation: { kind: "homes", text: "ended the test approval of {it}" },
  reinstate_user: { kind: "people", text: "restored {it}" },
  review_document: { kind: "documents", text: ({ decision }) => (decision === "APPROVED" ? "approved {it}" : "rejected {it}") },
  revoke_badge: { kind: "documents", text: "ended {it}" },
  seller_access_review: {
    kind: "people",
    text: ({ status }) => (status === "APPROVED" ? "approved {it} as a seller" : status === "SUSPENDED" ? "put the seller access of {it} on hold" : "rejected {it} as a seller"),
  },
  seller_access_preview_self_approval: { kind: "people", text: "got seller access from testing mode" },
  suspend_user: { kind: "people", text: "suspended {it}" },
  unhide_buyer_profile: { kind: "people", text: "made {it} visible again" },
};

function ofKind(kind: HistoryQuery["kind"]) {
  // Opening a document is no decision. It has a list of its own.
  const known = Object.keys(RULES).filter((action) => (kind ? RULES[action]!.kind === kind : RULES[action]!.kind !== "opened"));
  const unknown = kind === "other" ? Prisma.sql`OR entry.action <> ALL (${Object.keys(RULES)}::text[])` : Prisma.empty;
  return Prisma.sql`(entry.action = ANY (${known}::text[]) ${unknown})`;
}

/** What somebody did, and what was done to them or to anything of theirs. `meant` are their accounts. */
const ofPeople = Prisma.sql`(entry."actorUserId" IN (SELECT id FROM meant) OR entry."targetId" IN (
  SELECT id::text FROM meant
  UNION ALL SELECT home.id FROM public."SellerProperty" home JOIN meant ON meant.id = home."ownerUserId"
  UNION ALL SELECT paper.id FROM public."VerificationDocument" paper JOIN meant ON meant.id = paper."userId"
  UNION ALL SELECT profile.id FROM public."BuyerProfile" profile JOIN meant ON meant.id = profile."userId"
  UNION ALL SELECT badge.id FROM public."BuyerBadge" badge JOIN public."BuyerProfile" profile ON profile.id = badge."buyerProfileId" JOIN meant ON meant.id = profile."userId"
  UNION ALL SELECT invite.id FROM public."Invite" invite JOIN public."BuyerProfile" profile ON profile.id = invite."buyerProfileId" JOIN meant ON meant.id IN (profile."userId", invite."sellerId")
  UNION ALL SELECT report.id::text FROM public."MessageReport" report JOIN meant ON meant.id = report."reportedUserId"))`;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const detailsOf = ({ metadata }: Pick<Row, "metadata">) => (metadata && typeof metadata === "object" ? metadata : {}) as Details;
type Row = { action: string; actorUserId: string | null; createdAt: Date; id: string; metadata: unknown; targetId: string; targetType: string };

/**
 * What admins decided, newest first. It is a record to read: nothing on the site takes its state from it, except for the
 * admins that testing mode made (test-admins.ts). `person` is an account by its id, or whoever a name, an address or a
 * code means. In the answer it is what to show for the filter, and `nobody` says that there is no such person at all.
 * What was decided about a report is left out for the admin it was about, like the report itself.
 */
export async function history({ before, kind, person }: HistoryQuery, adminId: string, count = HISTORY_ROWS): Promise<{ entries: HistoryEntry[]; next: string | null; nobody: boolean; person: string }> {
  const byId = UUID.test(person);
  const [meant] = person ? await prisma.$queryRaw<{ email: string; name: string | null }[]>`
    SELECT account.email, account.name FROM public."User" account WHERE ${byId ? Prisma.sql`account.id = ${person}::uuid` : meantBy(person)} LIMIT 1` : [];
  const shown = byId ? (meant ? accountName(meant) : "") : person;
  if (person && !meant) return { entries: [], next: null, nobody: true, person: shown };
  const aboutMe = await isForOthers(adminId, adminId)
    ? Prisma.sql`AND entry."targetId" NOT IN (SELECT report.id::text FROM public."MessageReport" report WHERE report."reportedUserId" = ${adminId}::uuid)` : Prisma.empty;
  const rows = await prisma.$queryRaw<Row[]>`
    ${person ? Prisma.sql`WITH meant AS (SELECT account.id FROM public."User" account WHERE ${byId ? Prisma.sql`account.id = ${person}::uuid` : meantBy(person)})` : Prisma.empty}
    SELECT entry.id, entry.action, entry."actorUserId"::text AS "actorUserId", entry."targetType", entry."targetId", entry.metadata, entry."createdAt"
    FROM public."AdminAuditLog" entry
    WHERE ${ofKind(kind)} AND ${person ? ofPeople : Prisma.sql`true`} ${aboutMe}
      AND ${before ? Prisma.sql`(entry."createdAt", entry.id) < (SELECT last."createdAt", last.id FROM public."AdminAuditLog" last WHERE last.id = ${before})` : Prisma.sql`true`}
    ORDER BY entry."createdAt" DESC, entry.id DESC LIMIT ${count + 1}`;
  const page = rows.slice(0, count);
  const { actors, thingOf } = await look(page);
  return {
    entries: page.map((row) => {
      const details = detailsOf(row);
      const rule = RULES[row.action];
      const text = rule ? (typeof rule.text === "string" ? rule.text : rule.text(details)) : `did "${row.action.replace(/[_.]/g, " ").toLowerCase()}"`;
      const [start, end = ""] = text.split("{it}");
      const actor = actors.find(({ id }) => id === row.actorUserId);
      const note = details.reason ?? details.notes;
      return {
        after: end, at: row.createdAt.toISOString(), before: start!, id: row.id, note: typeof note === "string" && note.trim() ? note : null,
        // An account that is gone leaves its entries behind. What the clock did never had one.
        by: actor ? { href: `/admin/people/${actor.id}`, name: accountName(actor) } : { href: null, name: rule && !rule.clock ? "A former admin" : "LiberDoor" },
        it: text.includes("{it}") ? thingOf(row) : null,
      };
    }),
    next: rows.length > count ? page.at(-1)!.id : null,
    nobody: false,
    person: shown,
  };
}

const HOME = ["home", "seller_property"];
const PAPER = ["document", "verification_document"];
const REPORT = ["message_report", "report"];

/** The names of everything on one page, in one query for each kind of thing. */
async function look(rows: Row[]) {
  const ids = (types: string[]) => rows.filter(({ targetType }) => types.includes(targetType)).map(({ targetId }) => targetId);
  const owner = { select: { email: true, id: true, name: true } } as const;
  const place = { select: { addressLine1: true, addressLine2: true, city: true, propertyType: true } } as const;
  const [homes, papers, badges, profiles, reports, invites] = await Promise.all([
    prisma.sellerProperty.findMany({ select: { addressLine1: true, addressLine2: true, city: true, id: true, propertyType: true }, where: { id: { in: ids(HOME) } } }),
    prisma.verificationDocument.findMany({
      select: {
        documentType: true, id: true, ownershipEvidenceKind: true, propertyId: true, user: owner,
        property: place,
      },
      where: { id: { in: ids(PAPER) } },
    }),
    prisma.buyerBadge.findMany({ select: { badgeType: true, buyerProfile: { select: { user: owner } }, id: true }, where: { id: { in: ids(["badge"]) } } }),
    prisma.buyerProfile.findMany({ select: { id: true, user: owner }, where: { id: { in: ids(["buyer_profile"]) } } }),
    prisma.messageReport.findMany({ select: { id: true, reportedUser: owner }, where: { id: { in: ids(REPORT).filter((id) => UUID.test(id)) } } }),
    prisma.invite.findMany({ select: { buyerProfile: { select: { user: owner } }, id: true, property: place, seller: owner }, where: { id: { in: ids(["invite"]) } } }),
  ]);
  const accounts = await prisma.user.findMany({
    ...owner, where: { id: { in: [...ids(["user"]).filter((id) => UUID.test(id)), ...rows.flatMap(({ actorUserId }) => actorUserId ?? [])] } },
  });

  function thingOf(row: Row): Thing {
    const { targetId, targetType } = row;
    const details = detailsOf(row);
    /** A home by the address that was decided on. Its seller can have changed it since. */
    const address = typeof details.address === "string" ? details.address : null;
    const nameOf = (home: Parameters<typeof homeName>[0]) => address ?? homeName(home);
    /** Which kind it was, also when the thing itself is gone. */
    const kind = BUYER_DOCUMENTS.find(({ badge, value }) => badge === details.badge || value === details.document);
    const personHref = (id: string) => `/admin/people/${id}`;
    if (HOME.includes(targetType)) {
      const home = homes.find(({ id }) => id === targetId);
      return home ? { href: `/admin/homes/${home.id}`, name: nameOf(home) } : { href: null, name: address ?? "a home" };
    }
    if (PAPER.includes(targetType)) {
      const paper = papers.find(({ id }) => id === targetId);
      if (!paper) return { href: null, name: `a ${kind?.sentence ?? "document"}` };
      if (paper.property) {
        const label = labelOf(HOME_DOCUMENTS, paper.ownershipEvidenceKind);
        return { href: `/admin/homes/${paper.propertyId}`, name: `the ${label ? label.replace(/^[BP](?=[a-z])/, (letter) => letter.toLowerCase()) : "papers"} for ${nameOf(paper.property)}` };
      }
      const rule = documentRule(paper.documentType);
      return { href: rule ? `/admin/documents/${paper.id}` : personHref(paper.user.id), name: `the ${rule?.sentence ?? "document"} of ${accountName(paper.user)}` };
    }
    if (targetType === "badge") {
      const badge = badges.find(({ id }) => id === targetId);
      return badge ? { href: personHref(badge.buyerProfile.user.id), name: `the badge "${labelOf(BADGES, badge.badgeType)}" of ${accountName(badge.buyerProfile.user)}` } : { href: null, name: kind ? `a badge "${labelOf(BADGES, kind.badge)}"` : "a badge" };
    }
    if (targetType === "buyer_profile") {
      const profile = profiles.find(({ id }) => id === targetId);
      return profile ? { href: personHref(profile.user.id), name: `the buyer profile of ${accountName(profile.user)}` } : { href: null, name: "a buyer profile" };
    }
    if (REPORT.includes(targetType)) {
      const report = reports.find(({ id }) => id === targetId);
      return { href: report ? `/admin/reports/${report.id}` : null, name: report ? `the report about ${accountName(report.reportedUser)}` : "a report" };
    }
    if (targetType === "invite") {
      const invite = invites.find(({ id }) => id === targetId);
      if (!invite) return { href: null, name: "an invite" };
      const [from, to] = [accountName(invite.seller), accountName(invite.buyerProfile.user)];
      const talked = details.what === "chat" || details.what === "conversation"; // the word before 2026-12-24
      return { href: personHref(invite.seller.id), name: `the ${talked ? `chat between ${from} and ${to} about` : `invite from ${from} to ${to} for`} ${nameOf(invite.property)}` };
    }
    const account = accounts.find(({ id }) => id === targetId);
    // Somebody whose name was changed is called here what they were called until then.
    return account ? { href: personHref(account.id), name: typeof details.from === "string" ? details.from : accountName(account) } : { href: null, name: "somebody" };
  }
  return { actors: accounts, thingOf };
}
