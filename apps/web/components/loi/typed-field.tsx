"use client";

import { sameValue } from "@liber/validators/src/loi-terms";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Field, Input } from "../ui/form";
import { Quick } from "./edit-parts";
import styles from "./edit.module.css";
import { caretIn, readIn, typedOn, unitBehind, type Kind, type Typing } from "./typed";

/**
 * A field that takes what people type: "1.2M", "20%", "2 weeks". It passes the value on while they type and writes it out
 * neatly when they leave. What nobody can read changes nothing: the letter keeps what it said, and the field says so.
 */
export function TypedField<T>({ error, hideLabel, hint, kind, label, large = false, name, onValue, optional, placeholder, question, says, starts = false, usual, value }: {
  error?: string;
  hideLabel?: boolean;
  hint?: ReactNode;
  kind: Kind<T>;
  label: string;
  /** For the one number a page is about. */
  large?: boolean;
  name: string;
  onValue: (value: T | null) => void;
  optional?: boolean;
  placeholder?: string;
  /** For a value that is hard to believe. It waits until the field is left. */
  question?: string | false | null;
  /** What the value comes to: "$230,000 down and a loan of $920,000". It stands in the place of the hint. */
  says?: string;
  /** The dialog it stands in begins here. */
  starts?: boolean;
  /** Usual answers in the same row. Without `picked` the one that is the value is marked. */
  usual?: { label: string; options: { label: string; value: T | null }[]; picked?: (answer: T | null) => boolean };
  value: T | null;
}) {
  /** What is being typed, or was left without anybody understanding it. New with every key. */
  const [typing, setTyping] = useState<(Typing<T> & { caret: number | null }) | null>(null);
  const [left, setLeft] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Answered in another way, on another device for example.
  if (typing && !sameValue(typing.value, value)) setTyping(null);
  const unreadable = typing !== null && readIn(kind, typing) === undefined;
  const text = typing?.text ?? kind.write(value);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (typing && typing.caret !== null && input === document.activeElement) input?.setSelectionRange(typing.caret, typing.caret);
  }, [typing]);

  const input = (
    <Input
      autoComplete="off"
      data-focus={starts ? "" : undefined}
      data-large={large ? "" : undefined}
      // Nothing may be closed or sent while this is there: whoever typed it would think that it counts.
      data-unread={unreadable ? "" : undefined}
      // Digits are enough for all of it, and on a phone they are large.
      inputMode={kind.keyboard ?? "decimal"}
      onBlur={() => { setLeft(true); if (!unreadable) setTyping(null); }}
      onChange={({ currentTarget: { selectionStart, value: typed }, nativeEvent }) => {
        const pasted = /Paste|Drop|Replacement/.test((nativeEvent as InputEvent).inputType ?? "");
        const next = typedOn(kind, typing ?? { from: value, text, value }, typed, pasted);
        // Where commas have moved, the caret stays behind the same digit. Everywhere else the browser has put it right.
        setTyping({ ...next, caret: next.text === typed ? null : caretIn(next.text, typed.slice(0, selectionStart ?? typed.length)) });
        setLeft(false);
        onValue(next.value);
      }}
      placeholder={placeholder}
      ref={inputRef}
      type="text"
      value={text}
    />
  );
  const unit = unitBehind(text, kind.unit);
  const box = kind.prefix || kind.unit ? <div className="input-group">{kind.prefix ? <span aria-hidden="true">{kind.prefix}</span> : null}{input}{unit ? <span aria-hidden="true">{unit}</span> : null}</div> : input;
  const wrong = unreadable && left ? (typeof kind.wrong === "function" ? kind.wrong(typing.text) : kind.wrong) : undefined;
  return (
    <Field error={unreadable ? wrong : error} hideLabel={hideLabel} hint={(wrong ? undefined : (!typing && question) || says) || hint} label={label} name={name} optional={optional}>
      {usual ? (
        <div className={styles.beside}>
          {box}
          <Quick
            label={usual.label} onPick={(answer) => { setTyping(null); onValue(answer); }} options={usual.options}
            picked={(answer) => !unreadable && (usual.picked ? usual.picked(answer) : sameValue(answer, value))}
          />
        </div>
      ) : box}
    </Field>
  );
}
