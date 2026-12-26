"use client";

import { useEffect, useRef, useState } from "react";
import { publicNamePreview } from "../../lib/public-identity";
import { Field, Input } from "../ui/form";
import { keepTyped, typed } from "./typed";
import { useStart } from "./use-start";

/** Says how others will see the name, with the name itself as soon as it is one. */
export function NameField({ defaultValue = "", starts = false }: { defaultValue?: string; starts?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(defaultValue);

  // On the page before.
  useEffect(() => {
    if (!input.current) return;
    input.current.value ||= typed().name ?? "";
    setName(input.current.value);
  }, []);

  const seen = publicNamePreview(name);
  return (
    <Field hint={seen ? <>Others see <strong>{seen}</strong></> : "Others see your first name and last initial."} label="Full name" name="name">
      <Input
        autoCapitalize="words"
        autoComplete="name"
        data-focus={useStart(input, starts)}
        defaultValue={defaultValue}
        maxLength={160}
        onChange={(event) => { setName(event.currentTarget.value); keepTyped({ name: event.currentTarget.value }); }}
        ref={input}
        spellCheck={false}
      />
    </Field>
  );
}
