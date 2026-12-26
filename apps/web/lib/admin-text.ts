// Words of the admin pages that are worked out in the browser too.
import { countOf, dayKey, listOf, TIME_ZONE } from "./format";

/** How long something has been waiting: "12 min", "31 hours", "4 days". */
export function waited(since: Date | string, now = new Date()) {
  const minutes = Math.max(1, Math.floor((now.getTime() - new Date(since).getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? countOf(hours, "hour") : countOf(Math.floor(hours / 24), "day");
}

export type DealCount = { chats: number; invites: number };
/** "2 chats and 1 invite", or nothing when there are none. */
export const dealsText = ({ chats, invites }: DealCount) => listOf([...(chats ? [countOf(chats, "chat")] : []), ...(invites ? [countOf(invites, "invite")] : [])]);

const withDeals = (count: DealCount, one: string, several: string) => {
  const text = dealsText(count);
  return text && ` ${text} ${count.chats + count.invites === 1 ? one : several}`;
};
/** " 2 chats and 1 invite are on hold until then.", behind a sentence that says until when. Nothing when there are none. */
export const holdText = (count: DealCount) => withDeals(count, "is on hold until then.", "are on hold until then.");
/** " 2 chats and 1 invite go on.", for whatever ends the hold. */
export const resumeText = (count: DealCount) => withDeals(count, "goes on.", "go on.");
/** What hiding a buyer profile means. */
export const hideText = (name: string, count: DealCount) => `Sellers no longer see ${name}. Once ${name} has changed the profile it comes back to you.${holdText(count)}`;
/** What follows when a hidden profile shows again. Its buyer may have paused it, too. */
export function shownText(name: string, status: "ACTIVE" | "DRAFT" | "PAUSED", count: DealCount) {
  const what = { ACTIVE: `Showing it again lets sellers find ${name}.`, DRAFT: "Shown again, it is still not published.", PAUSED: "Shown again, it is still paused." }[status];
  return `${what}${resumeText(count)}`;
}
/** What suspending an account means. */
export const suspendText = (name: string, count: DealCount) => `${name} is logged out everywhere and can't log in.${withDeals(count, "ends for good.", "end for good.")}`;

/** "Suspended before, 2 reports, 1 not decided", or nothing about most people. */
export const knownText = ({ open, reports, suspendedBefore }: { open: number; reports: number; suspendedBefore: boolean }) =>
  [...(suspendedBefore ? ["Suspended before"] : []), ...(reports ? [countOf(reports, "report")] : []), ...(open ? [reports > 1 ? `${open} not decided` : "not decided"] : [])].join(", ");

/** "Robin Reed and Alex Kim", "Robin Reed, Alex Kim, Jo Lee and 8 others" */
export const some = (names: string[], most = 3) => listOf(names.length > most + 1 ? [...names.slice(0, most), `${names.length - most} others`] : names);

const monthDay = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", timeZone: TIME_ZONE });

/** "Dec 17 to 24", "Nov 26 to Dec 3" */
export function weekName({ from, to }: { from: string; to: string }) {
  const last = monthDay.format(new Date(to));
  return `${monthDay.format(new Date(from))} to ${dayKey(from).slice(0, 7) === dayKey(to).slice(0, 7) ? last.split(" ")[1] : last}`;
}

/** "Dec 24", for the head of a column: "Week ending", "Dec 17", "Dec 24". */
export const weekEnd = ({ to }: { to: string }) => monthDay.format(new Date(to));
