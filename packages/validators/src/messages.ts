// Chats: what people may send, look for and report.
import { z } from "zod";
import { needsWords } from "./admin-rules";
import { choice, optionalText, plainText, rowId, uuid } from "./text";
import { valuesOf } from "./catalog";
import { CHAT_ROWS_MAX, CHAT_TABS, MESSAGE_MAX, PROFILE_REPORT_REASONS, REPORT_DETAILS_MAX, REPORT_REASONS } from "./messages-text";

export * from "./messages-text";

/** `clientMessageId` is made up by the sender and stays the same when it is sent again, so a message exists once however often the connection breaks. */
export const messageInput = z.object({
  body: plainText(MESSAGE_MAX, { tooLong: `A message can have ${MESSAGE_MAX.toLocaleString("en-US")} characters. Send the rest in a second one.` }),
  clientMessageId: uuid,
});
export type MessageInput = z.output<typeof messageInput>;

export const chatParams = z.object({ conversationId: uuid });

/** The list of chats: one page of it, or some rows in which something has changed. */
export const chatListQuery = z.object({
  /** Where the page before ended: the time and id of its last row. */
  after: z.string().regex(/^\d{13,14}_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/).optional(),
  ids: z.string().transform((ids) => ids.split(",")).pipe(z.array(uuid).max(CHAT_ROWS_MAX)).optional(),
  q: optionalText(80),
  tab: choice(valuesOf(CHAT_TABS)).default("all"),
});

const lineNumber = z.coerce.number().int().min(0).max(2_147_483_647);
/** Lines of a chat after, around or before one of them; without any of these the newest. */
export const threadQuery = z.object({ after: lineNumber.optional(), around: lineNumber.optional(), before: lineNumber.optional() });

/** Everything up to this line has been on the screen. */
export const readInput = z.object({ seq: z.number().int().min(1).max(2_147_483_647) });

export const chatSettingsInput = z.object({ archived: z.boolean().optional(), muted: z.boolean().optional(), unread: z.literal(true).optional() });

const report = { block: z.literal("on").optional().transform(Boolean), details: optionalText(REPORT_DETAILS_MAX) };
const reason = <const T extends readonly string[]>(values: T) => z.enum(values, { error: "Choose what is wrong." });
/** "Something else" says nothing by itself. */
const isSaid = ({ category, details }: { category: string; details?: string | null }) => !needsWords(category) || Boolean(details);
const SAY_IT = { message: "Say in a few words what is wrong.", path: ["details"] };
export const reportInput = z.object({ ...report, category: reason(valuesOf(REPORT_REASONS)), conversationId: uuid, messageId: uuid }).refine(isSaid, SAY_IT);
export const buyerReportInput = z.object({ ...report, buyerProfileId: rowId, category: reason(valuesOf(PROFILE_REPORT_REASONS)) }).refine(isSaid, SAY_IT);
