import { z } from "zod";
import { checkSeller, LOI_MAX_CENTS, LOI_MAX_RATE, LOI_SCHEMA_VERSION, type LoiCost, type LoiTerms } from "./loi-terms";
import { optionalText, uuid } from "./text";

export * from "./loi-money";
export * from "./loi-terms";

/**
 * The shape of a letter somebody is writing: the right parts in the right sizes, however unfinished. Whether it can be
 * sent is decided by checkTerms(), which the page asks too.
 */
const words = (max: number) => optionalText(max).transform((value) => value ?? "");
/** The longer texts are saved also when they are too long: checkTerms() says by how much, and nothing else of the letter is at risk meanwhile. */
const text = optionalText(20_000, { tooLong: "One of the texts is much too long to be saved. Shorten it first." }).transform((value) => value ?? "");
const cents = z.int().min(0).max(LOI_MAX_CENTS);
const days = z.int().min(0).max(9_999).nullable();
const months = z.int().min(1).max(600).nullable();
const role = z.enum(["BUYER", "SELLER"]);
const amount = z.union([z.strictObject({ bps: z.int().min(0).max(10_000) }), z.strictObject({ cents })]);
const costParts = z.strictObject({ buyerCents: cents.nullable(), payer: z.enum(["BUYER", "NONE", "SELLER", "SPLIT"]).nullable(), sellerCents: cents.nullable() });
/** Only a side that pays has an amount. */
const payersOnly = <T extends LoiCost>(value: T): T => ({
  ...value,
  buyerCents: value.payer === "BUYER" || value.payer === "SPLIT" ? value.buyerCents : null,
  sellerCents: value.payer === "SELLER" || value.payer === "SPLIT" ? value.sellerCents : null,
});
const cost = costParts.transform(payersOnly);
const contact = z.strictObject({ company: words(160), email: words(254), name: words(160), phone: words(40) });

const financing = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("CASH") }),
  z.strictObject({ loan: z.enum(["CONVENTIONAL", "FHA", "OTHER", "REHAB", "VA"]), note: text, type: z.literal("LOAN") }),
  z.strictObject({
    amortizationMonths: months, balloonMonth: months, interestOnly: z.boolean(), note: text, rateBps: z.number().min(0).max(LOI_MAX_RATE).multipleOf(0.1).nullable(),
    termMonths: months, type: z.literal("SELLER"),
  }),
]);
const possession = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("CLOSING") }),
  z.strictObject({ days, type: z.literal("LATER") }),
  z.strictObject({ cents: cents.nullable(), days, paid: z.enum(["DAILY", "ESCROW", "MONTHLY", "WEEKLY"]), type: z.literal("RENT_BACK") }),
  z.strictObject({ estoppel: z.boolean(), note: text, type: z.literal("TENANT") }),
  z.strictObject({ note: text, type: z.literal("OTHER") }),
]);

export const loiTermsSchema = z.strictObject({
  agent: contact.extend({ license: words(40) }).nullable(),
  agentFee: z.strictObject({ amount: amount.nullable(), payer: role.nullable() }).nullable(),
  appraisalDays: days,
  buyerContact: contact,
  buyerName: words(200),
  city: z.enum(["NO", "UNSURE", "YES"]).nullable(),
  closingDays: days,
  condition: text,
  costsNote: text,
  credit: z.strictObject({ cents: cents.nullable(), note: text }).nullable(),
  death: z.strictObject({ answer: z.enum(["NO", "YES"]), fromSeller: z.boolean() }).nullable(),
  deposit: amount,
  disclosureDays: days,
  down: amount.nullable(),
  escrow: cost,
  escrowCompany: contact.nullable(),
  excluded: text,
  exclusions: text,
  financing,
  hoaCertificate: cost,
  hoaDocuments: cost,
  hoaTransfer: cost,
  included: z.array(text).max(1_000).transform((items) => [...new Set(items.filter(Boolean))]),
  inspectionDays: days,
  itemsCharge: cost.nullable(),
  lender: contact.nullable(),
  loanDays: days,
  possession,
  price: cents.nullable(),
  retrofit: cost,
  saleConditions: text,
  schemaVersion: z.literal(LOI_SCHEMA_VERSION),
  special: text,
  title: cost,
  titleCompany: contact.nullable(),
  titleDays: days,
  transferTax: cost,
  ulaCents: cents.nullable(),
  vesting: text,
  warranty: costParts.extend({ company: words(160), extras: text, maximumCents: cents.nullable(), note: words(500) }).transform(payersOnly).nullable(),
}) satisfies z.ZodType<LoiTerms>;

/** What a browser saves while somebody writes. `sequence` is the version it answers, `version` the draft it continues (0 for none). */
export const loiDraftSchema = z.strictObject({ sequence: z.int().min(0), terms: loiTermsSchema, version: z.int().min(0) });

/** The key that makes a repeated request harmless: the same press is the same id. */
const actionId = uuid;
const sequence = z.coerce.number().int().min(0).max(10_000);
export const startLoiSchema = z.object({ conversationId: uuid });
export const answerLoiSchema = z.object({ actionId, letterId: uuid, sequence });
export const sendLoiSchema = answerLoiSchema.extend({ version: z.coerce.number().int().min(1) });

/** What became of agreed terms, as one of the two says it. `was`: how it stood on their page. */
export const loiOutcomeSchema = z.object({ letterId: uuid, say: z.enum(["CONTRACT", "FELL_THROUGH", "SALE_CLOSED", "TAKE_BACK"]), was: z.enum(["aligned", "contract", "fell", "sold"]) });
export type LoiOutcomeWord = z.infer<typeof loiOutcomeSchema>["say"];

/** What somebody expects to pay themselves, empty for "nobody knows": their agent as a share or a sum, and everything else. */
const whole = (max: number) => z.preprocess((value) => (value === "" || value === undefined ? null : Number(value)), z.int().min(0).max(max).nullable());
export const ownCostsSchema = z.object({ agentBps: whole(10_000), agentCents: whole(LOI_MAX_CENTS), letterId: uuid, otherCents: whole(LOI_MAX_CENTS) });

/** Who sells, once both have agreed. Three empty fields take it back. */
export const loiSellerSchema = z.object({ email: words(254), letterId: uuid, name: words(200), phone: words(40) }).superRefine(({ email, name, phone }, context) => {
  if (!email && !name && !phone) return;
  for (const [field, message] of Object.entries(checkSeller({ email, name, phone }))) if (message) context.addIssue({ code: "custom", message, path: [field] });
});
