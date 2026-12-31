"use client";

import { hasSomething, MESSAGE_MAX } from "@liber/validators";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { firstName } from "../../lib/person";
import { touch } from "../../lib/touch";
import { Icon } from "../icon";
import { StartLoi } from "../loi/start-loi";
import { Popover } from "../ui/popover";
import type { Chat } from "./chat";
import { isBusy } from "./focus";
import styles from "./foot.module.css";
import { readyLines, timesWords } from "./next-step";
import { keepDraft, onOtherBox, send, showDraft, wordsFor } from "./outbox";
import { useMessages } from "./state";

/** From here on it says how many characters are left. */
const COUNT_FROM = MESSAGE_MAX - 100;
/** The server counts like this: an emoji is one, and what nobody can see is nothing. */
const lengthOf = (text: string) => (hasSomething(text) ? [...text.normalize("NFC").trim()].length : 0);

/**
 * The box to write in. It is never switched off: what somebody writes goes out at once, or waits and says so. The words
 * stay in the box itself and are kept on this computer with every letter. With `reply` it is a buyer's first answer.
 */
export function Composer({ chat, now, onTimes, reply = false }: { chat: Chat; now: Date; onTimes: () => void; reply?: boolean }) {
  const { id, letter, mayStartLetter, person } = chat;
  const name = firstName(person);
  const box = useRef<HTMLTextAreaElement>(null);
  const draft = useMessages((state) => state.drafts[id]);
  const [length, setLength] = useState(0);
  const [tooLong, setTooLong] = useState(false);
  const { above, menu } = readyLines(chat, now);
  const offered = reply ? menu : above;

  const measure = useCallback(() => {
    const field = box.current!;
    setLength(lengthOf(field.value));
    if (CSS.supports("field-sizing", "content")) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }, []);

  useLayoutEffect(() => {
    const field = box.current!;
    field.value = wordsFor(id, field.value);
    measure();
  }, [draft, id, measure]);

  useEffect(() => {
    if (!touch() && !isBusy()) box.current!.focus({ preventScroll: true });
    return () => showDraft(id);
  }, [id]);

  // Another tab of this browser has sent these words, or has gone on writing them.
  useEffect(() => onOtherBox((other, text) => {
    if (other !== id || !box.current) return;
    box.current.value = text;
    measure();
  }), [id, measure]);

  function write(text: string) {
    box.current!.value = text;
    keepDraft(id, text);
    setTooLong(false);
    measure();
    box.current!.focus();
  }

  /** Ready-made words take the place of others like them. What somebody wrote themselves stays in front of them. */
  function quick(text: string) {
    const own = box.current!.value.trim();
    write(own && ![...above, ...menu].some((one) => one.text === own) ? `${own} ${text}` : text);
  }

  function submit() {
    const text = box.current!.value.trim();
    if (lengthOf(text) > MESSAGE_MAX) setTooLong(true);
    else if (hasSomething(text)) {
      send(id, text);
      write("");
    }
    box.current!.focus();
  }

  function onKeyDown(event: KeyboardEvent) {
    // Under a finger Enter makes a new line, as in every messenger, and the button sends. While a word is still being put
    // together (Japanese, accents) Enter belongs to that. Safari says so only with the number 229.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229 || touch()) return;
    event.preventDefault();
    submit();
  }

  const left = MESSAGE_MAX - length;
  return (
    <>
      {offered.length && !length ? (
        <div aria-label="Quick replies" className={`side-scroll ${styles.quick}`} role="group">
          {offered.map(({ label, text, value }) => <button className="chip" key={value} onClick={() => quick(text)} type="button">{label}</button>)}
        </div>
      ) : null}
      <form className={styles.writer} method="dialog" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <Popover
          label="Add" role="menu" rootClassName={styles.add}
          trigger={(props) => (
            <button {...props} aria-label={letter || mayStartLetter ? "Add a tour, a letter or a quick reply" : "Add a tour or a quick reply"} className="icon-button"><Icon name="plus" size={24} /></button>
          )}
        >
          {(close) => (
            <>
              <button className="menu-item" onClick={() => { close(); onTimes(); }} role="menuitem" type="button">
                <Icon name="calendar" size={20} />{timesWords(chat, now)}
              </button>
              {letter ? <Link className="menu-item" href={letter.href} role="menuitem"><Icon name="doc" size={20} />Open LOI</Link>
                : mayStartLetter ? (
                  <StartLoi className="menu-item" conversationId={id}>
                    <Icon name="doc" size={20} /><span>Write a letter of intent<small className={`meta ${styles.what}`}>Your terms in writing. Not an offer or a contract.</small></span>
                  </StartLoi>
                ) : null}
              <div className="menu-line" />
              {menu.map(({ label, text, value }) => <button className="menu-item" key={value} onClick={() => { close(); quick(text); }} role="menuitem" type="button">{label}</button>)}
            </>
          )}
        </Popover>
        <div className={styles.field} data-wrong={tooLong ? "" : undefined}>
          <textarea
            aria-describedby={`rule-${id}`}
            aria-invalid={tooLong || undefined}
            aria-label={`Message to ${name}`}
            autoComplete="off"
            enterKeyHint="enter"
            onChange={(event) => { keepDraft(id, event.currentTarget.value); setTooLong(false); measure(); }}
            onKeyDown={onKeyDown}
            placeholder={reply ? `Reply to ${name}` : "Message"}
            ref={box}
            rows={1}
          />
          {/* Pressing it must not take the focus out of the box, or the keyboard of a phone would close. */}
          <button aria-label="Send" className={styles.send} data-empty={length ? undefined : ""} onMouseDown={(event) => event.preventDefault()} type="submit"><Icon name="send" size={20} strokeWidth={2.2} /></button>
        </div>
      </form>
      <p className={styles.under} id={`rule-${id}`}>
        <span>Keep it about the home. No sensitive details or payments.</span>
        {length > COUNT_FROM ? (
          <span aria-live="polite" data-count="" data-wrong={left < 0 ? "" : undefined}>{left >= 0 ? `${left} left` : `${-left} too many`}</span>
        ) : null}
      </p>
    </>
  );
}
