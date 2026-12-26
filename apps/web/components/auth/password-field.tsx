"use client";

import { PASSWORD_MIN } from "@liber/validators/src/account";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "../icon";
import { Field, Input } from "../ui/form";
import styles from "./fields.module.css";
import { useStart } from "./use-start";

const isEnough = (password: string) => [...password.trim()].length >= PASSWORD_MIN;

/** A password with an eye to look at it. `fresh` is for choosing one: it says what is needed and ticks it off. */
export function PasswordField({ fresh = false, label = "Password", name = "password", starts = false }: { fresh?: boolean; label?: string; name?: string; starts?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [capsLock, setCapsLock] = useState(false);
  const [isLong, setLong] = useState(false);
  const [shown, setShown] = useState(false);

  // Browsers offer to save a password only from a hidden field.
  useEffect(() => {
    const form = input.current?.form;
    const hide = () => setShown(false);
    form?.addEventListener("submit", hide);
    return () => form?.removeEventListener("submit", hide);
  }, []);

  const onKey = (event: KeyboardEvent) => setCapsLock(event.getModifierState("CapsLock"));
  const rule = fresh ? (
    <span className={styles.rule} data-done={isLong ? "" : undefined}>
      <Icon name="check" size={16} strokeWidth={2.4} />At least {PASSWORD_MIN} characters. Try a few random words.
    </span>
  ) : null;

  return (
    <Field hint={capsLock ? <>{rule}<span>Caps Lock is on.</span></> : rule ?? undefined} label={label} name={name}>
      <div className={styles.password}>
        <Input
          autoCapitalize="none"
          autoComplete={fresh ? "new-password" : "current-password"}
          autoCorrect="off"
          data-focus={useStart(input, starts)}
          onBlur={() => setCapsLock(false)}
          onChange={(event) => setLong(isEnough(event.currentTarget.value))}
          onKeyDown={onKey}
          onKeyUp={onKey}
          ref={input}
          spellCheck={false}
          type={shown ? "text" : "password"}
        />
        <button aria-label="Show password" aria-pressed={shown} className={styles.reveal} onClick={() => setShown(!shown)} type="button">
          <Icon name={shown ? "eye-off" : "eye"} size={20} />
        </button>
      </div>
    </Field>
  );
}
