"use client";

import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type Ref } from "react";
import { areaContext, COUNTY, liesIn, loadAreas, partInText, wishName, type Area, type AreaList } from "../../lib/areas";
import { ownHits, plainText, type AreaHit } from "../../lib/area-search";
import { highlightSegments } from "../../lib/highlight";
import { touch } from "../../lib/touch";
import { Icon, type IconName } from "../icon";
import { useFloat } from "../ui/float";
import { toast } from "../ui/toast";
import styles from "./area-combobox.module.css";

/** Shown before anything is typed or was ever searched. */
const LARGEST = ["los-angeles", "long-beach", "san-fernando-valley", "san-gabriel-valley", "south-bay", "westside-la"];
const RECENT_KEY = "liber:recent-areas";
const MOST_RECENT = 5;

/** Something else that can be found in the box, such as a home of one's own. */
export type OwnEntry = {
  icon?: IconName;
  key: string;
  /** The small line under the title. */
  line: string;
  onPick: () => void;
  /** Every word it can be found by, the title among them: "905 Sample Court Pasadena 91104". See `ownHits`. */
  search: string;
  title: string;
};
export type AreaBox = {
  /** Takes what is typed, as Enter does, before something else goes on. False: somebody has to choose first, and the box says so. */
  take: () => Promise<boolean>;
};

type Props = {
  /** Where people collect several: those they have, by slug. They stand in the list with a check. */
  chosen?: string[];
  className?: string;
  label: string;
  /** The box was emptied: no place any more. */
  onClear?: () => void;
  /** Offers the place somebody is in, and goes there. Answers like `onText`. */
  onHere?: (still: () => boolean) => Promise<string | void>;
  /** Answers with a message when the place cannot be taken. */
  onPick: (area: Area) => string | void;
  /**
   * Takes a text with a number that names no place: a street address. Answers with a message to show, or nothing when it
   * took care of it. `still` says whether the box still holds that text: whoever typed on wants something else.
   */
  onText?: (text: string, still: () => boolean) => Promise<string | void>;
  /** Entries of its own. They stand before the places. */
  own?: OwnEntry[];
  placeholder?: string;
  ref?: Ref<AreaBox>;
  size?: "md" | "lg";
  /** The chosen place. Leave it out where people collect several: the box then empties itself after each pick. */
  value?: Pick<Area, "name" | "slug"> | null;
};
type Entry = { kind: "here" } | { hit: AreaHit; kind: "area"; recent?: boolean } | { kind: "own"; own: OwnEntry };

/**
 * The search box for places: cities, neighborhoods, regions and ZIP codes. Nothing is ever chosen by guessing: a place is
 * picked from the list, or typed exactly. With a `value` the box says what is chosen and never anything else once it is left.
 */
export function AreaCombobox({ chosen, className = "", label, onClear, onHere, onPick, onText, own, placeholder = "City, neighborhood or ZIP", ref, size = "md", value }: Props) {
  const ownId = useId();
  const listId = `${ownId}-list`;
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const collects = value === undefined;
  const chosenName = value?.name ?? "";
  const [text, setText] = useState(chosenName);
  const [shownFor, setShownFor] = useState(value?.slug);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [message, setMessage] = useState("");
  /** The text that is being looked up, and what will come of it. */
  const [asking, setAsking] = useState<string | null>(null);
  const asked = useRef<{ answer: Promise<boolean>; text: string } | null>(null);
  const busy = asking !== null && asking === text.trim();
  const [locating, setLocating] = useState(false);
  /** What the box holds now, for an answer that comes later. */
  const holds = useRef(text);
  const [list, setList] = useState<AreaList | null>(null);
  const [recent, setRecent] = useState<string[]>([]);

  // A place chosen elsewhere (a link, Back, a cleared filter) shows here too.
  if (value?.slug !== shownFor) {
    setShownFor(value?.slug);
    setText(chosenName);
    setMessage("");
    // Whoever has just emptied it looks for another place.
    if (value) setOpen(false);
  }
  const untouched = !text.trim() || (Boolean(value) && text === chosenName);
  const found = useMemo(() => (list && !untouched ? list.search(text) : null), [list, text, untouched]);
  const locates = Boolean(onHere);

  const entries = useMemo((): Entry[] => {
    if (!untouched) return [...ownHits(own ?? [], text).map((one) => ({ kind: "own", own: one }) as const), ...(found?.hits ?? []).map((hit) => ({ hit, kind: "area" }) as const)];
    const known = (slugs: string[], recent: boolean): Entry[] => slugs.flatMap((slug) => {
      const area = chosen?.includes(slug) ? undefined : list?.bySlug.get(slug);
      return area ? [{ hit: { area, match: "exact" }, kind: "area", recent }] : [];
    });
    const recents = known(recent, true);
    return [...(locates ? [{ kind: "here" } as const] : []), ...(collects ? known([COUNTY], false) : []), ...(recents.length ? recents : known(LARGEST, false))];
  }, [chosen, collects, found, list, locates, own, recent, text, untouched]);

  useFloat(boxRef, panelRef, { gap: 4, open, stretch: true });
  useEffect(() => { holds.current = text; }, [text]);
  /** The answer to Enter can come after something else was chosen, and what the page has by then must not be lost. */
  const newest = useRef(onPick);
  useEffect(() => { newest.current = onPick; }, [onPick]);
  // However it was chosen: from the list, by an address, on the map.
  const current = value?.slug;
  useEffect(() => { if (current) remember(current); }, [current]);
  useEffect(() => {
    if (active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);

  const isIn = () => document.activeElement === inputRef.current;

  function show() {
    setOpen(true);
    setRecent(readRecent());
    if (list) return;
    loadAreas().then(setList, () => setMessage("Could not load the places. Check your connection and try again."));
  }

  function type(next: string) {
    setText(next);
    setMessage("");
    setActive(-1);
    show();
  }

  function closeWith(next: string) {
    holds.current = next;
    setText(next);
    setMessage("");
    setActive(-1);
    setOpen(false);
  }

  /** Found: the keyboard of a phone makes way for what the page shows now. Where somebody collects places they go on typing. */
  function done(next: string) {
    closeWith(next);
    // A moment later, when leaving the box knows of the new place.
    if (!collects && touch()) requestAnimationFrame(() => inputRef.current?.blur());
  }

  /** What was typed and not chosen goes. An emptied box means no place, where that is possible. */
  function putBack() {
    const clears = Boolean(value && onClear && !text.trim());
    closeWith(clears ? "" : chosenName);
    if (clears) onClear!();
  }

  /** Says what is wrong where it was typed. Somebody who has gone on meanwhile hears it as a toast. */
  function say(problem: string, fetchBack = false) {
    const here = fetchBack || isIn();
    if (!here && !collects) { putBack(); toast(problem); return false; }
    setMessage(problem);
    if (here) setOpen(true);
    if (fetchBack) inputRef.current?.focus();
    return false;
  }

  function pick({ area, part }: AreaHit) {
    const refusal = newest.current(area);
    if (refusal) return say(refusal, true);
    remember(area.slug);
    setLocating(false);
    done(collects ? "" : area.name);
    if (part) toast(partInText(part, area));
    return true;
  }

  function pickOwn(entry: OwnEntry) {
    done(chosenName);
    entry.onPick();
    return true;
  }

  function choose(entry: Entry) {
    if (entry.kind === "here") void goHere();
    else if (entry.kind === "own") pickOwn(entry.own);
    else pick(entry.hit);
  }

  /** The browser asks for permission by itself, and tells nobody when that is refused for good. */
  async function goHere() {
    if (locating || !onHere) return;
    const typed = holds.current;
    setLocating(true);
    setMessage("");
    let problem: string | void;
    try {
      problem = await onHere(() => holds.current === typed);
    } catch {
      problem = "Could not look that up. Check your connection and try again.";
    }
    setLocating(false);
    if (holds.current !== typed) return;
    setActive(-1);
    if (problem) say(problem);
    else done(chosenName);
  }

  /** Takes what is typed when it is clear what is meant, and otherwise says what is missing. True: the box is done. */
  function settle(fetchBack = false): Promise<boolean> {
    const typed = text.trim();
    if (!typed) return Promise.resolve(true);
    if (asked.current?.text === typed) return asked.current.answer;
    const still = () => holds.current.trim() === typed;
    const lookUp = async () => {
      setAsking(typed);
      try {
        const { exact, hits, outside } = (list ?? await loadAreas()).search(typed);
        if (!still()) return false;
        const mine = ownHits(own ?? [], typed);
        if (mine[0] && plainText(typed).startsWith(plainText(mine[0].title))) return pickOwn(mine[0]);
        if (exact.length === 1) return pick(hits[0]!);
        if (hits.length || mine.length) {
          // The next Enter takes the first entry only when it begins like this. What merely sounds alike has to be chosen.
          setActive(mine.length || (!exact.length && hits[0]!.match === "prefix") ? 0 : -1);
          say(exact.length ? `More than one place is called “${typed}”. Choose one.` : "Choose a place from the list.", fetchBack);
          if (fetchBack) inputRef.current?.setSelectionRange(text.length, text.length); // the name can also be typed to its end
          return false;
        }
        if (outside || !onText || !/\d/.test(typed)) return say(outside ? OUTSIDE : unknown(typed), fetchBack);
        const problem = await onText(typed, still);
        if (!still()) return true;
        if (problem) return say(problem, fetchBack);
        done(chosenName);
        return true;
      } catch {
        return still() && say("Could not look that up. Check your connection and try again.", fetchBack);
      } finally {
        setAsking((now) => (now === typed ? null : now));
      }
    };
    const answer = lookUp();
    asked.current = { answer, text: typed };
    void answer.finally(() => { asked.current = null; });
    return answer;
  }
  useImperativeHandle(ref, () => ({ take: () => settle(true) }));

  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) show();
      const count = entries.length;
      if (count) setActive((now) => (event.key === "ArrowDown" ? now + 1 : (now <= 0 ? count : now) - 1) % count);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const entry = open ? entries[active] : undefined;
      if (entry) choose(entry);
      else if (value && untouched) putBack();
      else if (untouched) show();
      else void settle();
    } else if (event.key === "Escape" && (open || text !== chosenName)) {
      event.preventDefault();
      event.stopPropagation();
      closeWith(chosenName);
    }
  }

  const isRecent = untouched && entries.some((entry) => entry.kind === "area" && entry.recent);
  const nothing = () => (found?.outside ? OUTSIDE : onText && /\d/.test(text) ? "Press Enter to search for this address." : unknown(text.trim()));
  const note = message || (!list ? "Loading places…"
    : untouched ? (isRecent ? "Recent" : "Largest places")
      : !entries.length ? nothing()
        : entries.every((entry) => entry.kind === "area" && entry.hit.match === "fuzzy") ? "Did you mean" : "");
  /** The note is about the places below it, not about what is always offered. */
  const fixed = untouched ? entries.filter((entry) => entry.kind === "here" || (entry.kind === "area" && entry.hit.area.slug === COUNTY)).length : 0;

  function row(entry: Entry, index: number) {
    const props = {
      "aria-selected": index === active,
      id: `${listId}-${index}`,
      onClick: () => choose(entry),
      onMouseDown: (event: MouseEvent) => event.preventDefault(),
      onMouseMove: () => setActive(index),
      role: "option",
    };
    if (entry.kind === "here") {
      return (
        <li aria-busy={locating || undefined} className={`${styles.option} ${styles.here}`} key="here" {...props}>
          {locating ? <span aria-hidden="true" className="spinner" /> : <Icon name="locate" size={20} />}
          <span className={styles.name}>{locating ? "Finding your location…" : "Current location"}</span>
        </li>
      );
    }
    const isChosen = entry.kind === "area" && Boolean(chosen?.includes(entry.hit.area.slug));
    const { icon, key, line, title }: Pick<OwnEntry, "icon" | "key" | "line" | "title"> = entry.kind === "own" ? { ...entry.own, icon: entry.own.icon ?? "home", key: `own ${entry.own.key}` } : {
      icon: isChosen ? "check" : entry.recent ? "clock" : "map-pin",
      key: entry.hit.area.slug,
      line: lineOf(entry.hit, chosen, list),
      title: chosen && entry.hit.area.slug === COUNTY ? wishName({ city: null, label: entry.hit.area.name }) : entry.hit.area.name,
    };
    return (
      <li className={styles.option} data-chosen={isChosen ? "" : undefined} key={key} {...props}>
        <Icon name={icon!} size={20} />
        <span>
          <span className={styles.name}>
            {highlightSegments(title, untouched ? "" : text).map((part, at) => (part.match ? <mark key={at}>{part.text}</mark> : part.text))}
          </span>
          {line ? <span className="meta">{line}</span> : null}
        </span>
      </li>
    );
  }

  return (
    <div
      className={`${styles.root} ${className}`}
      onBlur={(event) => {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        // Only the window has lost the focus: somebody fetches an address from another tab.
        if (isIn()) return;
        setOpen(false);
        setActive(-1);
        if (!collects && !busy && !locating) putBack();
      }}
    >
      <div className={`input-group ${styles.box}`} data-size={size} ref={boxRef}>
        <Icon name="search" size={20} />
        <input
          aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-describedby={`${ownId}-status`}
          aria-expanded={open}
          aria-label={label}
          autoComplete="off"
          className="input"
          enterKeyHint="search"
          id={ownId}
          maxLength={120}
          onChange={(event) => type(event.target.value)}
          onClick={() => { if (!open) show(); }}
          onFocus={(event) => { show(); event.currentTarget.select(); }}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          ref={inputRef}
          role="combobox"
          spellCheck={false}
          type="text"
          value={text}
        />
        {busy ? <span aria-hidden="true" className="spinner" /> : null}
        {text && !busy ? (
          <button
            aria-label="Clear"
            className="icon-button"
            onClick={() => { type(""); inputRef.current?.focus(); if (value) onClear?.(); }}
            type="button"
          >
            <Icon name="close" size={18} />
          </button>
        ) : null}
      </div>
      <div className={`popover ${styles.panel}`} popover="manual" ref={panelRef}>
        <ul aria-label={isRecent ? "Recent places" : "Places"} id={listId} role="listbox">
          {entries.slice(0, fixed).map(row)}
          {note ? <li className={styles.note} data-attention={message ? "" : undefined} role="presentation">{note}</li> : null}
          {entries.slice(fixed).map((entry, index) => row(entry, fixed + index))}
        </ul>
      </div>
      <span aria-live="polite" className="visually-hidden" id={`${ownId}-status`}>
        {open ? `${locating ? "Finding your location…" : message || (entries.length ? "" : note)} ${entries.length && !locating ? `${entries.length} ${entries.length === 1 ? "suggestion" : "suggestions"}. Use the arrow keys to choose.` : ""}`.trim() : ""}
      </span>
    </div>
  );
}

const OUTSIDE = "LiberDoor covers Los Angeles County only.";
const unknown = (text: string) => `We don't know “${text}”. Try a city or a ZIP code.`;

/** What stands under a place: what it is, or what it has to do with the places somebody has already. */
function lineOf({ area, part }: AreaHit, chosen: string[] | undefined, list: AreaList | null) {
  if (chosen?.includes(area.slug)) return "On your list";
  if (chosen && area.slug === COUNTY) return "";
  const around = chosen?.find((slug) => liesIn(area, slug));
  if (around) return `Already part of ${list?.bySlug.get(around)?.name ?? "your list"}`;
  const context = areaContext(area);
  return part && !context.includes(part) ? `${context} · includes ${part}` : context;
}

function readRecent() {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(kept) ? kept.filter((slug): slug is string => typeof slug === "string").slice(0, MOST_RECENT) : [];
  } catch {
    return [];
  }
}

function remember(slug: string) {
  if (slug === COUNTY) return; // it stands above them
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([slug, ...readRecent().filter((item) => item !== slug)].slice(0, MOST_RECENT)));
  } catch {
    // Only a convenience: some browsers allow no storage.
  }
}
