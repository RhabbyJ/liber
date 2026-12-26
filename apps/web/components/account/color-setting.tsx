"use client";

import { useRef, useState } from "react";
import { avatarColorNames } from "../../lib/avatar-variant";
import { saveColor } from "../../server/account/settings";
import { Avatar } from "../ui/avatar";
import { call } from "../ui/call";
import { toast, toastRefusal } from "../ui/toast";
import styles from "./account.module.css";

export function ColorSetting({ color, name }: { color: number; name: string }) {
  const [chosen, setChosen] = useState(color);
  const saved = useRef(color);
  const wanted = useRef(color);
  const isSaving = useRef(false);

  /** Arrow keys walk through the colors: what was passed while one is being saved is left out. */
  async function choose(next: number) {
    setChosen(next);
    wanted.current = next;
    if (isSaving.current) return;
    isSaving.current = true;
    let result = null;
    while (wanted.current !== saved.current) {
      const now = wanted.current;
      result = await call(saveColor, { color: now });
      if (!result.ok) break;
      saved.current = now;
    }
    isSaving.current = false;
    if (!result) return;
    if (result.ok) return toast("Saved");
    setChosen(wanted.current = saved.current);
    toastRefusal(result);
  }

  return (
    <div aria-label="Color" className={styles.swatches} role="radiogroup">
      {avatarColorNames.map((label, index) => (
        <label key={label} title={label}>
          <input
            aria-label={label}
            autoComplete="off"
            checked={index === chosen}
            name="color"
            onChange={() => void choose(index)}
            type="radio"
            value={index}
          />
          <Avatar person={{ color: index, name }} size={36} />
        </label>
      ))}
    </div>
  );
}
