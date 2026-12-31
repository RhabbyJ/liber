import { configuredSiteOrigin } from "../site-origin";

type Appointment = {
  /** When this time was agreed. */
  agreedAt: Date;
  conversationId: string;
  minutes: number;
  /** The full address. Only the two people of a tour may get this file. */
  place: string;
  startsAt: Date;
  /** "10 Team Grove" */
  title: string;
  with: string;
};

/**
 * A tour as a calendar file, with a reminder an hour before. The entry is named after the chat, which has one agreed tour
 * at a time, so adding a new time moves the old entry instead of leaving it there.
 */
export function calendarFile({ agreedAt, conversationId, minutes, place, startsAt, title, with: name }: Appointment) {
  const origin = configuredSiteOrigin();
  const about = `With ${name}${origin ? `\n${origin}/messages/${conversationId}` : ""}`;
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//LiberDoor//Tours//EN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${conversationId}@liber`,
    `SEQUENCE:${Math.floor(agreedAt.getTime() / 1000)}`,
    `DTSTAMP:${stamp(agreedAt)}`,
    `DTSTART:${stamp(startsAt)}`,
    `DTEND:${stamp(new Date(startsAt.getTime() + minutes * 60_000))}`,
    `SUMMARY:${text(`Home tour: ${title}`)}`,
    `LOCATION:${text(place)}`,
    `DESCRIPTION:${text(about)}`,
    "STATUS:CONFIRMED",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${text(`Home tour: ${title}`)}`,
    "TRIGGER:-PT1H",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].map(folded).join("\r\n") + "\r\n";
}

/** "20261226T223000Z" */
const stamp = (at: Date) => at.toISOString().replace(/[-:]|\.\d{3}/g, "");

/** What people typed cannot end the line or start a new field. */
const text = (value: string) => value.replace(/[\\;,]/g, (sign) => `\\${sign}`).replace(/\r\n?|\n/g, "\\n").replace(/[\u0000-\u001f\u007f]/g, "");

/** Lines may have 75 bytes; a longer one goes on in the next, after a space. No character is cut in half. */
function folded(line: string) {
  const parts: string[] = [];
  let part = "";
  for (const character of line) {
    if (Buffer.byteLength(part + character) > (parts.length ? 74 : 75)) {
      parts.push(part);
      part = "";
    }
    part += character;
  }
  return [...parts, part].join("\r\n ");
}
