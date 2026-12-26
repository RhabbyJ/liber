// Every number and date on the site is written here, so the same thing looks the same everywhere. Browser-safe.

/** Homes, tours and deadlines are in Los Angeles; so are the times, whoever reads them. */
export const TIME_ZONE = "America/Los_Angeles";

const dollars = new Intl.NumberFormat("en-US", { currency: "USD", maximumFractionDigits: 0, style: "currency" });
const cents = new Intl.NumberFormat("en-US", { currency: "USD", style: "currency" });
const plain = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

/** "$1,250,000" */
export const money = (value: number) => dollars.format(value);
/** "$1,250,000.50", for sums that are exact to the cent. */
export const exactMoney = (value: number) => (Number.isInteger(value) ? dollars : cents).format(value);
/** "1,850", "2.5" */
export const number = (value: number) => plain.format(value);

/** "$1.25M", "$1.125M", "$850K", "$900": never more than there is, as "$1.13M" would be. */
export function shortMoney(value: number) {
  if (value >= 999_500) return `$${trimZeros((value / 1_000_000).toFixed(3))}M`;
  if (value >= 1_000) return `$${Math.round(value / 1_000)}K`;
  return dollars.format(value);
}
const trimZeros = (text: string) => (text.includes(".") ? text.replace(/\.?0+$/, "") : text);

/** "$900K to $1.2M", "Up to $1.2M", "From $900K", or "" when neither end is known. */
export function moneyRange(from: number | null | undefined, to: number | null | undefined, write: (value: number) => string = shortMoney) {
  if (from && to) return write(from) === write(to) ? write(to) : `${write(from)} to ${write(to)}`;
  if (to) return `Up to ${write(to)}`;
  return from ? `From ${write(from)}` : "";
}

/** "1 buyer", "1,204 buyers" */
export function countOf(value: number, one: string, many = `${one}s`) {
  return `${number(value)} ${value === 1 ? one : many}`;
}

/** "Garage, pool and yard" */
export function listOf(words: string[], joiner = "and") {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} ${joiner} ${words.at(-1)}`;
}

/** A label in the middle of a sentence: "guest unit (ADU)", but "EV charger". */
export const inSentence = (label: string) => (/^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label);

/** Labels as one phrase: "Garage, pool and EV charger". Names of places go through listOf. */
export const phraseOf = (labels: string[], joiner = "and") => listOf(labels.map((label, index) => (index ? inSentence(label) : label)), joiner);

type Moment = Date | string;
const formats = {
  clock: new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: TIME_ZONE }),
  day: new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", timeZone: TIME_ZONE }),
  dayYear: new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", timeZone: TIME_ZONE, year: "numeric" }),
  key: new Intl.DateTimeFormat("en-US", { day: "2-digit", month: "2-digit", timeZone: TIME_ZONE, year: "numeric" }),
  weekday: new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", timeZone: TIME_ZONE, weekday: "short" }),
};

/**
 * A line can end before or after these words, not between them. Safari puts a narrow space before "PM", the server and Chrome a
 * normal one: React would take that for another page and draw everything anew.
 */
export const together = (words: string) => words.replace(/[ \u202f]/g, "\u00a0");
/** The same words with ordinary spaces, for what leaves the site as plain text. */
export const plainSpaces = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
const written = (format: Intl.DateTimeFormat) => (at: Moment) => together(format.format(new Date(at)));

/** "Dec 24, 2026" */
export const date = written(formats.dayYear);
/** "Thu, Dec 24" */
export const weekday = written(formats.weekday);

/** For headings, which break so that their lines are equally long: a house number stays on the line of its street. */
export const besideStreet = (text: string) => text.replace(/(\d\S*) (?=\p{L})/u, "$1\u00a0");

/** "3:40 PM" in Los Angeles */
export const clock = written(formats.clock);
/** "3:40 PM PT". Whoever looks for a home here can still live somewhere else. */
export const zonedClock = (at: Moment) => `${clock(at)}\u00a0PT`;
/** "Thu, Dec 24 at 3:40 PM PT", for tours and other moments. */
export const dateTime = (at: Moment) => `${weekday(at)} at ${zonedClock(at)}`;
/** "Sat, Dec 26, 11:00 AM PT": the end of something, on a page that stays, in the bell and in a mail. */
export const endTime = (at: Moment) => `${weekday(at)}, ${zonedClock(at)}`;
/** "Sat 11:00 AM PT": the same in small letters beside the time that is left. Only for the next days. */
export const shortEndTime = (at: Moment) => `${weekday(at).split(",")[0]}\u00a0${zonedClock(at)}`;
/** "2026-12-24": the Los Angeles day, for comparing and grouping. */
export function dayKey(at: Moment) {
  // From its parts: browsers do not agree on how a whole date of this kind is written.
  const part = Object.fromEntries(formats.key.formatToParts(new Date(at)).map(({ type, value }) => [type, value]));
  return `${part.year}-${part.month}-${part.day}`;
}

/** How many midnights in Los Angeles lie between the two. A day there has 23 or 25 hours when the clocks change. */
export const daysSince = (at: Moment, now = new Date()) => Math.round((Date.parse(dayKey(now)) - Date.parse(dayKey(at))) / 86_400_000);

/** "Today", "Yesterday", "Thu, Dec 24", and the year once it is another one. */
export function dayName(at: Moment, now = new Date()) {
  const days = daysSince(at, now);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return dayKey(at).slice(0, 4) === dayKey(now).slice(0, 4) ? weekday(at) : date(at);
}

/** "Just now", "5 min ago", "3 h ago", "Yesterday", "4 days ago", then "Dec 3". */
export function ago(at: Moment, now = new Date()) {
  const minutes = Math.floor((now.getTime() - new Date(at).getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  // By the calendar: 26 hours ago can be the day before yesterday.
  const days = daysSince(at, now);
  if (minutes < 24 * 60 || days === 0) return `${Math.floor(minutes / 60)} h ago`;
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return dayKey(at).slice(0, 4) === dayKey(now).slice(0, 4) ? written(formats.day)(at) : date(at);
}

/** The time until then, and in what it is counted. Null once it is over. */
function remaining(until: Moment, now: Date): [amount: number, unit: "day" | "hour" | "minute"] | null {
  const minutes = Math.ceil((new Date(until).getTime() - now.getTime()) / 60_000);
  if (minutes <= 0) return null;
  if (minutes < 60) return [minutes, "minute"];
  const hours = Math.floor(minutes / 60);
  return hours < 72 ? [hours, "hour"] : [Math.floor(hours / 24), "day"];
}

/** The time until then inside a sentence: "31 hours", "1 hour", "35 minutes", "3 days", or "" once it is over. */
export function timeSpan(until: Moment, now = new Date()) {
  const left = remaining(until, now);
  return left ? countOf(...left) : "";
}

/** "47 h left", "35 min left", "3 days left", or "" once it is over. */
export function timeLeft(until: Moment, now = new Date()) {
  const left = remaining(until, now);
  return left ? `${left[0]} ${{ day: "days", hour: "h", minute: "min" }[left[1]]} left` : "";
}
