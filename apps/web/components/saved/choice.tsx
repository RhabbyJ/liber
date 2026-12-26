import styles from "./choice.module.css";

/** One of a few, beside its label. On a phone the label is only read out: what is chosen says enough. */
export function Choice<Value extends string>({ label, onChange, options, value }: {
  label: string;
  onChange: (value: Value) => void;
  options: { label: string; value: Value }[];
  value: Value | undefined;
}) {
  return (
    <label className={styles.choice}>
      <span>{label}</span>
      <select className="input" onChange={({ target }) => onChange(target.value as Value)} value={value}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

export type HomeOption = { id: string; name: string; ready: boolean };

/** The home buyers are compared with. With only one there is nothing to choose. */
export function HomeChoice({ home, homes, onChange }: { home: string | undefined; homes: HomeOption[]; onChange: (id: string) => void }) {
  if (homes.length < 2) return null;
  return <Choice label="Your home" onChange={onChange} options={homes.map(({ id, name, ready }) => ({ label: ready ? name : `${name} (not ready)`, value: id }))} value={home} />;
}
