import { HOME_TYPES, type HomeType } from "@liber/validators";
import type { InputHTMLAttributes } from "react";
import { Icon, type IconName } from "../icon";
import styles from "./type-tiles.module.css";

const ICONS: Record<HomeType, IconName> = { CONDO: "condo", HOME: "home", LAND: "land", MANUFACTURED: "manufactured", TOWNHOUSE: "townhouse" };

// The kinds of home, as pictures to press. Real radios or checkboxes for inside a <Field group>, which names them.

/** The one kind a home is. */
export function TypeTiles({ defaultValue, name, onValue }: { defaultValue?: HomeType; name: string; onValue?: (type: HomeType) => void }) {
  return <Tiles box={(value) => ({ defaultChecked: value === defaultValue, name, onChange: () => onValue?.(value), type: "radio", value })} />;
}

/** All kinds a buyer would take. */
export function TypesTiles({ onValues, values }: { onValues: (types: HomeType[]) => void; values: readonly HomeType[] }) {
  return <Tiles box={(value) => ({ checked: values.includes(value), onChange: ({ target }) => onValues(target.checked ? [...values, value] : values.filter((type) => type !== value)), type: "checkbox" })} />;
}

function Tiles({ box }: { box: (type: HomeType) => InputHTMLAttributes<HTMLInputElement> }) {
  return (
    <div className={styles.frame}>
      <div className={styles.tiles}>
        {HOME_TYPES.map(({ label, value }) => (
          <label className={styles.tile} key={value}>
            <input {...box(value)} />
            <Icon name={ICONS[value]} size={24} />
            {label}
          </label>
        ))}
      </div>
    </div>
  );
}
