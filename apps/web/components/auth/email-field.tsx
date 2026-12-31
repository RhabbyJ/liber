"use client";

import { likelyEmail } from "@liber/validators/src/account";
import { useEffect, useEffectEvent, useRef, useState, type ComponentProps } from "react";
import { Field, Input } from "../ui/form";
import styles from "./fields.module.css";
import { keepTyped, typed } from "./typed";
import { useStart } from "./use-start";

type Props = Pick<ComponentProps<"input">, "enterKeyHint"> & { defaultValue?: string; fresh?: boolean; label?: string; starts?: boolean };

/**
 * Asks about a likely slip ("Did you mean maya@gmail.com?") and stands filled in on the next sign-in page. `fresh` is
 * for another address than the one they log in with now.
 */
export function EmailField({ defaultValue = "", enterKeyHint = "go", fresh = false, label = "Email", starts = false }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [meant, setMeant] = useState<string | null>(null);
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);

  // On the page before. Nothing is written over what stands here by now, nor over a saved login, which a script cannot see yet.
  const start = useEffectEvent(() => {
    const before = input.current?.value || (fresh ? "" : typed().email);
    if (!input.current || !before) return;
    input.current.value ||= before;
    change(before);
  });
  useEffect(() => {
    start();
    return () => clearTimeout(pause.current);
  }, []);

  // Asked as soon as they stop typing. When they leave the box it is too late: the button below would move away under the press.
  function change(email: string) {
    if (!fresh) keepTyped({ email });
    setMeant(null);
    clearTimeout(pause.current);
    pause.current = setTimeout(() => setMeant(likelyEmail(email)), 400);
  }

  function take(email: string) {
    if (!input.current) return;
    input.current.value = email;
    change(email);
    input.current.focus();
  }

  return (
    <Field
      hint={meant ? <>Did you mean <button className={`link ${styles.inline}`} onClick={() => take(meant)} type="button">{meant}</button>?</> : undefined}
      label={label}
      name="email"
    >
      <Input
        autoCapitalize="none"
        autoComplete={fresh ? "email" : "username"}
        autoCorrect="off"
        data-focus={useStart(input, starts)}
        defaultValue={defaultValue}
        enterKeyHint={enterKeyHint}
        inputMode="email"
        onChange={(event) => change(event.currentTarget.value)}
        ref={input}
        spellCheck={false}
        type="email"
      />
    </Field>
  );
}
