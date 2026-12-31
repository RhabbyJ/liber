import { contactDetailIn } from "./buyer-rules";

// What a seller writes about a home, checked while they type and again on the server. No zod in here: the browser loads it.

export const DESCRIPTION_MAX = 2_000;
export const CAPTION_MAX = 120;

/** Why a text for buyers cannot stay as it is, or an empty string. Contact details are kept out as in the note of an invite. */
export function homeTextProblem(text: string, most: number) {
  if ([...text.trim()].length > most) return `Keep it to ${most.toLocaleString("en-US")} characters.`;
  const found = contactDetailIn(text);
  return found ? `This looks like ${found}. Leave it out: buyers reach you on LiberDoor.` : "";
}
