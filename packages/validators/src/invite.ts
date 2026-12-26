// Sending and answering invites.
import { z } from "zod";
import { valuesOf } from "./catalog";
import { hasContactDetails, INVITE_NOTE_MAX, NO_CONTACT_DETAILS, OPENINGS } from "./invite-text";
import { optionalText, rowId } from "./text";

export * from "./invite-text";

export const inviteInput = z.object({ inviteId: rowId });
/** `seq` is the number of the newest line on the screen. */
export const seenInput = inviteInput.extend({ seq: z.coerce.number().int().min(1).max(2_147_483_647) });

export const newInviteInput = z.object({
  buyerProfileId: rowId,
  homeId: z.string({ error: "Choose a home." }).pipe(rowId),
  note: optionalText(INVITE_NOTE_MAX).refine((note) => !note || !hasContactDetails(note), NO_CONTACT_DETAILS),
  opening: z.enum(valuesOf(OPENINGS), { error: "Choose how to begin." }),
});
