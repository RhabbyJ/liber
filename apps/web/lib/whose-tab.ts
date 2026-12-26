/**
 * Whose tab this is. Two people can use one browser: whoever logs in in another tab is logged in here as well, with the
 * page of the first one still on the screen. So whatever a page changes says who it was made for, and the server refuses
 * when that is somebody else by now (server/core/person.ts).
 */

/** The field of a form and the header of a request that say so. */
export const PERSON_FIELD = "liber-person";
export const PERSON_HEADER = "x-liber-person";

let person: string | undefined;
/** The last account that was logged in here. */
let account = "";
let channel: BroadcastChannel | undefined;
const forgetting = new Set<() => void>();
const listeners = new Set<(person: string) => void>();

/** The account this tab belongs to, "" for a guest. Only for one's own requests: ids of accounts are not shown to anybody. */
export const currentPerson = () => person ?? "";

/** For what a module keeps about somebody as long as the tab is open: `forget` is called once somebody else has logged in here. */
export function onPersonChange(forget: () => void) {
  forgetting.add(forget);
  return () => { forgetting.delete(forget); };
}

/** Hears whose tab another one of this browser is, each time one is loaded or somebody logs in or out there. */
export function onOtherTab(listener: (person: string) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Reaches the other tabs of this browser. Undefined where nothing may be stored: Firefox then refuses to make one. */
export function tabChannel(name: string) {
  try {
    return typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel(name);
  } catch {
    return undefined;
  }
}

/** The frame says for whom the server has made it. */
export function enter(next: string) {
  if (person !== undefined && person !== next) for (const forget of [...forgetting]) forget();
  person = next;
  // Somebody else has logged in over a page of the first one. Nothing of that may stay on the screen or in memory.
  if (next && account && next !== account) location.reload();
  account = next || account;
  if (!channel) {
    channel = tabChannel("liber-person");
    if (channel) channel.onmessage = ({ data }) => { if (typeof data === "string") for (const listener of [...listeners]) listener(data); };
  }
  channel?.postMessage(next);
}
