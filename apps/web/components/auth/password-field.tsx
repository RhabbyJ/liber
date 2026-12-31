"use client";

import { PASSWORD_MIN } from "@liber/validators/src/account";
import { useEffect, useRef, useState, type ComponentProps, type KeyboardEvent } from "react";
import { Icon } from "../icon";
import { Field, Input, useFormPending } from "../ui/form";
import styles from "./fields.module.css";
import { useStart } from "./use-start";

type Props = Pick<ComponentProps<"input">, "enterKeyHint"> & { fresh?: boolean; label?: string; name?: string; starts?: boolean };

/** A password with an eye to look at it. `fresh` is for choosing one: it says what is needed, then how much of it is missing, and ticks it off. */
export function PasswordField({ enterKeyHint = "go", fresh = false, label = "Password", name = "password", starts = false }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [capsLock, setCapsLock] = useState(false);
  const [length, setLength] = useState(0);
  const [shown, setShown] = useState(false);
  const pending = useFormPending();

  // Browsers offer to save a password only from a hidden field.
  useEffect(() => {
    const form = input.current?.form;
    const hide = () => setShown(false);
    form?.addEventListener("submit", hide);
    return () => form?.removeEventListener("submit", hide);
  }, []);
  // Dots cannot be corrected: what is typed next takes the place of a wrong password. One that is too short goes on instead.
  useEffect(() => {
    if (!pending && !fresh && input.current?.matches("[aria-invalid]")) input.current.select();
  }, [fresh, pending]);

  const onKey = (event: KeyboardEvent) => setCapsLock(event.getModifierState("CapsLock"));
  const missing = PASSWORD_MIN - length;
  const also = capsLock ? "Caps Lock is on." : !fresh || missing <= 0 ? "" : length ? `${missing} more to go.` : "Try a few random words.";
  const rule = fresh ? (
    <span className={styles.rule} data-done={missing <= 0 ? "" : undefined}>
      <Icon name="check" size={16} strokeWidth={2.4} />At least {PASSWORD_MIN} characters. {also}
    </span>
  ) : null;

  return (
    <Field hint={rule ?? (also || undefined)} label={label} name={name}>
      <div className={styles.password}>
        <Input
          autoCapitalize="none"
          autoComplete={fresh ? "new-password" : "current-password"}
          autoCorrect="off"
          data-focus={useStart(input, starts)}
          enterKeyHint={enterKeyHint}
          onBlur={() => setCapsLock(false)}
          onChange={(event) => setLength([...event.currentTarget.value.trim()].length)}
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
