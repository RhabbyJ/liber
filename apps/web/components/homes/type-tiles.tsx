import { HOME_TYPES, type HomeType } from "@liber/validators";
import { Icon, type IconName } from "../icon";
import styles from "./type-tiles.module.css";

const ICONS: Record<HomeType, IconName> = { CONDO: "condo", HOME: "home", LAND: "land", MANUFACTURED: "manufactured", TOWNHOUSE: "townhouse" };

/** One kind of home, as pictures to press. Real radios for inside a <Field group>, which names them. */
export function TypeTiles({ defaultValue, name, onValue }: { defaultValue?: HomeType; name: string; onValue?: (type: HomeType) => void }) {
  return (
    <div className={styles.frame}>
      <div className={styles.tiles}>
        {HOME_TYPES.map(({ label, value }) => (
          <label className={styles.tile} key={value}>
            <input defaultChecked={value === defaultValue} name={name} onChange={() => onValue?.(value)} type="radio" value={value} />
            <Icon name={ICONS[value]} size={24} />
            {label}
          </label>
        ))}
      </div>
    </div>
  );
}
