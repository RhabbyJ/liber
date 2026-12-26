// What the forms of admins may send.
import { z } from "zod";
import {
  BADGE_ENDINGS, DEAL_ENDINGS, DOCUMENT_REJECTIONS, HOME_REJECTIONS, HOME_REVOCATIONS, needsWords, PROFILE_HIDINGS, REASON_NOTE_MAX, REPORT_DISMISSALS, REPORT_STEPS,
  SELLER_HOLDS, SELLER_REJECTIONS, stepReasons, SUSPENSIONS,
} from "./admin-rules";
import { priceProblem } from "./buyer-rules";
import { LIMITS, valuesOf } from "./catalog";
import { optionalMoney } from "./numbers";
import { choice, choices, optionalText, rowId, uuid } from "./text";

export * from "./admin-rules";

/**
 * The state an admin was looking at when they pressed. When somebody was faster it no longer matches, and nobody
 * overrules a decision they have not seen.
 */
const seen = z.string({ error: "Open this page again." }).max(120);
/** The list a case was opened from: afterwards the next one of it opens. Without it the page stays where it is. */
export const CASE_LISTS = ["all", "sellers", "homes", "documents", "profiles", "reports"] as const;
export type CaseList = (typeof CASE_LISTS)[number];
const show = choice(CASE_LISTS);

function withReason<const L extends readonly { label: string; value: string }[], S extends z.ZodRawShape>(list: L, shape: S) {
  return z.object({ ...shape, note: optionalText(REASON_NOTE_MAX), reason: z.enum(valuesOf(list), { error: "Choose a reason." }) })
    .superRefine((input, context) => {
      const { note, reason } = input as { note?: string; reason: string };
      if (needsWords(reason) && !note) context.addIssue({ code: "custom", message: "Say why in your own words.", path: ["note"] });
    });
}

const home = { propertyId: rowId, seen, show };
export const approveHomeInput = z.object(home);
export const rejectHomeInput = withReason([...HOME_REJECTIONS, ...HOME_REVOCATIONS], home);

const document = { documentId: rowId, seen, show };
const checkbox = z.preprocess((value) => value === "on" || value === true, z.boolean());
const day = z.preprocess((value) => (value === "" ? undefined : value), z.iso.date("Enter a day of the calendar.").optional());
/**
 * Until when a paper counts is what it says itself. `validUntil` is missing only when somebody has looked and it says
 * nothing. `covers`: the highest price a paper about money is enough for; the server knows which ones those are.
 */
export const approveDocumentInput = z.object({
  ...document, noDate: checkbox, validUntil: day,
  covers: optionalMoney({ like: "850,000", max: LIMITS.price }).superRefine((price, context) => {
    const problem = priceProblem(price ?? null);
    if (problem) context.addIssue({ code: "custom", message: problem });
  }),
})
  .refine(({ noDate, validUntil }) => noDate || validUntil, { message: "Enter the date it says, or check that it says none.", path: ["validUntil"] })
  .transform(({ noDate, validUntil, ...input }) => ({ ...input, validUntil: noDate ? undefined : validUntil }));
export const rejectDocumentInput = withReason([...DOCUMENT_REJECTIONS, ...BADGE_ENDINGS], document);
export const endBadgeInput = withReason(BADGE_ENDINGS, { badgeId: rowId });

const seller = { seen, show, userId: uuid };
export const approveSellerInput = z.object(seller);
export const rejectSellerInput = withReason(SELLER_REJECTIONS, seller);
export const suspendSellerInput = withReason(SELLER_HOLDS, seller);

const person = { userId: uuid };
export const personInput = z.object(person);
export const restorePersonInput = z.object({ ...person, seen });
export const suspendPersonInput = withReason(SUSPENSIONS, person);

const profile = { buyerProfileId: rowId, seen, show };
export const showProfileInput = z.object(profile);
export const hideProfileInput = withReason(PROFILE_HIDINGS, profile);

export const endDealInput = withReason(DEAL_ENDINGS, { inviteId: rowId });

const report = { reportId: uuid, seen, show };
export const dismissReportInput = withReason(REPORT_DISMISSALS, report);
export const actOnReportInput = withReason([...SUSPENSIONS, ...PROFILE_HIDINGS], {
  ...report,
  steps: choices(valuesOf(REPORT_STEPS)).refine((steps) => steps.length > 0, "Choose at least one step.")
    .refine((steps) => steps.length === 1 || !steps.includes("HIDE_PROFILE"), "Choose one step."),
}).refine(({ reason, steps }) => stepReasons(steps).some(({ value }) => value === reason), { message: "Choose a reason.", path: ["reason"] });
export const showMessageInput = z.object(report);

export const testHomeInput = z.object({ propertyId: rowId });
