"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { highlightSegments } from "../../lib/highlight";
import { lookUpAddress, type AddressAnswer, type AddressOption } from "../../lib/property-address";
import { lacksNumber, looksLikeAddress } from "../../lib/property-address-text";
import { Icon } from "../icon";
import { useFloat } from "../ui/float";
import { Input } from "../ui/form";
import styles from "./address-combobox.module.css";

/** A pause in the typing this long asks. */
const PAUSE_MS = 220;

type Props = {
  autoFocus?: boolean;
  /** The box was left. */
  onLeave?: () => void;
  /** Offers to type the whole address by hand. */
  onManual?: () => void;
  onPick: (address: AddressOption) => void;
  onText: (text: string) => void;
  placeholder?: string;
  size?: "md" | "lg";
  text: string;
};

/**
 * The box for a street address, with suggestions from Los Angeles County. What is typed always stands: a suggestion is
 * only taken when somebody picks it, and without the lookup the box is an ordinary one. For inside a <Field>.
 */
export function AddressCombobox({ autoFocus, onLeave, onManual, onPick, onText, placeholder, size = "md", text }: Props) {
  const listId = `${useId()}-list`;
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  /** What to ask about. Null while nobody has typed since the last pick. */
  const [wanted, setWanted] = useState<string | null>(null);
  const [answer, setAnswer] = useState<AddressAnswer & { text: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const known = useRef(new Map<string, AddressAnswer>());

  const asks = wanted !== null && looksLikeAddress(wanted);
  const busy = asks && answer?.text !== wanted;
  const shown = asks ? answer : null;
  const hits = shown?.kind === "hits" ? shown.hits : [];
  const manual = Boolean(onManual) && !busy && shown !== null && shown.kind !== "outside";
  const count = hits.length + (manual ? 1 : 0);

  useEffect(() => {
    if (!asks) return;
    const before = known.current.get(wanted);
    const stop = new AbortController();
    const timer = setTimeout(() => {
      Promise.resolve(before ?? lookUpAddress(wanted, stop.signal)).then((found) => {
        if (found.kind !== "refused") known.current.set(wanted, found);
        setAnswer({ ...found, text: wanted });
      }, () => undefined); // called off
    }, before ? 0 : PAUSE_MS);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [asks, wanted]);

  const note = wanted && lacksNumber(wanted) ? "Start with the house number, like 1200 Oak St."
    : !shown ? ""
      : shown.kind === "outside" ? "This is outside Los Angeles County, the only place LiberDoor covers."
        : shown.kind === "refused" ? shown.message
          : hits.length || busy ? "" : "We can't find this address in Los Angeles County.";
  const visible = open && (note !== "" || count > 0);
  useFloat(boxRef, panelRef, { gap: 4, open: visible, stretch: true });
  useEffect(() => {
    if (active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);

  function close() {
    setOpen(false);
    setActive(-1);
  }
  /** Asks about an address that stands there already: somebody came back to it. */
  function ask() {
    setWanted(text);
    setOpen(true);
  }
  function choose(index: number) {
    const hit = hits[index];
    close();
    if (!hit) { onManual?.(); return; }
    setWanted(null);
    onPick(hit);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (wanted === null && text && (event.key === "ArrowDown" || (event.key === "Enter" && onManual))) {
      event.preventDefault();
      ask();
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && count) {
      event.preventDefault();
      setOpen(true);
      setActive((now) => (event.key === "ArrowDown" ? now + 1 : (now <= 0 ? count : now) - 1) % count);
    } else if (event.key === "Enter" && visible && count) {
      event.preventDefault();
      // The first press shows what the second one takes.
      if (active >= 0) choose(active);
      else setActive(0);
    } else if (event.key === "Escape" && visible) {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  }

  const status = !visible ? "" : hits.length ? `${hits.length} ${hits.length === 1 ? "address" : "addresses"}. Use the arrow keys to choose.` : `${note}${note && onManual ? " Press the down arrow to enter it yourself." : ""}`;
  return (
    <div
      className={styles.root}
      onBlur={(event) => {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        close();
        onLeave?.();
      }}
    >
      <div className={`input-group ${styles.box}`} data-size={size} ref={boxRef}>
        <Icon name={size === "lg" ? "search" : "map-pin"} size={20} />
        <Input
          aria-activedescendant={visible && active >= 0 ? `${listId}-${active}` : undefined}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={visible}
          autoComplete="off"
          autoFocus={autoFocus}
          data-focus={autoFocus ? "" : undefined} // for a dialog, which opens too late for autoFocus
          enterKeyHint="search"
          maxLength={160}
          onChange={(event) => { onText(event.target.value); setWanted(event.target.value); setActive(-1); setOpen(true); }}
          onClick={() => (wanted === null && text && onManual ? ask() : setOpen(true))}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          ref={inputRef}
          role="combobox"
          spellCheck={false}
          type="text"
          value={text}
        />
        {busy ? <span aria-hidden="true" className="spinner" /> : null}
        {text && !busy && size === "lg" ? (
          <button aria-label="Clear" className="icon-button" onClick={() => { onText(""); setWanted(null); close(); inputRef.current?.focus(); }} type="button">
            <Icon name="close" size={18} />
          </button>
        ) : null}
      </div>
      <div className={`popover ${styles.panel}`} popover="manual" ref={panelRef}>
        {note ? <p className={styles.note}>{note}</p> : null}
        <ul aria-label="Addresses" id={listId} role="listbox">
          {hits.map((hit, index) => (
            <Option active={index === active} id={`${listId}-${index}`} key={hit.label} onActive={() => setActive(index)} onPick={() => choose(index)}>
              <Icon name="map-pin" size={20} />
              <span className={styles.lines}>
                <span>{highlightSegments(hit.street, text).map((part, at) => (part.match ? <mark key={at}>{part.text}</mark> : part.text))}</span>
                <span className="meta">{hit.city}, CA {hit.zip}</span>
              </span>
            </Option>
          ))}
          {manual ? (
            <Option active={active === hits.length} id={`${listId}-${hits.length}`} onActive={() => setActive(hits.length)} onPick={() => choose(hits.length)}>
              <Icon name="pencil" size={20} />
              <span>{hits.length ? "Not in the list? Enter it yourself" : "Enter it yourself"}</span>
            </Option>
          ) : null}
        </ul>
      </div>
      <span aria-live="polite" className="visually-hidden">{status}</span>
    </div>
  );
}

function Option({ active, children, id, onActive, onPick }: { active: boolean; children: ReactNode; id: string; onActive: () => void; onPick: () => void }) {
  return (
    <li aria-selected={active} className={styles.option} id={id} onClick={onPick} onMouseDown={(event) => event.preventDefault()} onMouseMove={onActive} role="option">
      {children}
    </li>
  );
}
