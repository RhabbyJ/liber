"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { isOneWord, publicNamePreview } from "../../lib/public-identity";
import { Field, Input } from "../ui/form";
import { keepTyped, typed } from "./typed";
import { useStart } from "./use-start";

/** Says how others will see the name, with the name itself as soon as it is one, and what is missing while it is a single word. */
export function NameField({ defaultValue = "", enterKeyHint = "go", starts = false }: Pick<ComponentProps<"input">, "enterKeyHint"> & { defaultValue?: string; starts?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(defaultValue);

  // On the page before.
  useEffect(() => {
    if (!input.current) return;
    input.current.value ||= typed().name ?? "";
    setName(input.current.value);
  }, []);

  const seen = publicNamePreview(name);
  const hint = !seen ? "Others see your first name and last initial."
    : isOneWord(name) ? "Your first and last name, as on your ID."
      : <>Others see <strong>{seen}</strong></>;
  return (
    <Field hint={hint} label="Full name" name="name">
      <Input
        autoCapitalize="words"
        autoComplete="name"
        data-focus={useStart(input, starts)}
        defaultValue={defaultValue}
        enterKeyHint={enterKeyHint}
        maxLength={160}
        onChange={(event) => { setName(event.currentTarget.value); keepTyped({ name: event.currentTarget.value }); }}
        ref={input}
        spellCheck={false}
      />
    </Field>
  );
}
