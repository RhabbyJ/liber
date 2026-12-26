// Tours: a proposal of up to three times, and the answers to it.
import { z } from "zod";
import { optionalText, uuid } from "./text";
import { TOUR_LENGTHS, TOUR_NOTE_MAX, TOUR_TIMES_MAX } from "./tour-text";

export * from "./tour-text";

/** What a clock in Los Angeles shows: "2026-12-26T14:30". Only the server turns it into a moment. */
const pacificClock = z.string().regex(/^20\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d$/, "Choose a day and a time.");

/** `clientActionId` stays the same when the same proposal is sent again. */
export const tourInput = z.object({
  clientActionId: uuid,
  minutes: z.literal(TOUR_LENGTHS.map(({ value }) => value), { error: "Choose how long the tour takes." }),
  note: optionalText(TOUR_NOTE_MAX),
  times: z.array(pacificClock, { error: "Choose at least one time." }).min(1, "Choose at least one time.")
    .max(TOUR_TIMES_MAX, `Choose up to ${TOUR_TIMES_MAX} times.`).transform((times) => [...new Set(times)].sort()),
});
export type TourInput = z.output<typeof tourInput>;

export const tourParams = z.object({ conversationId: uuid, tourId: uuid });

/** Yes to one of the times, no to all of them, or taking back what stands. */
export const tourAnswer = z.discriminatedUnion("answer", [
  z.object({ answer: z.literal("confirm"), at: z.iso.datetime({ error: "Choose one of the times." }) }),
  z.object({ answer: z.literal("decline") }),
  z.object({ answer: z.literal("cancel") }),
]);
export type TourAnswer = z.output<typeof tourAnswer>;
