"use client";

import { HomeLine } from "../home/home-line";
import { HomePhotoView } from "../home/photo";
import { Icon } from "../icon";
import { Popover } from "../ui/popover";
import filter from "./filter-menu.module.css";
import styles from "./home-menu.module.css";
import { useCloseOnBack } from "./filter-menu";
import { useSearch } from "./search-context";

/** Which home is it about? Its price, its rooms and its place then fill the search. */
export function HomeMenu({ onPick }: { onPick: (id: string | null) => void }) {
  const { home, homes } = useSearch();
  if (!homes.length) return null;
  return (
    <Popover
      className={`menu ${styles.homes}`}
      label="Which home?"
      role="menu"
      rootClassName={`${filter.filter} ${home ? filter.set : ""}`}
      trigger={(props) => (
        <>
          <button {...props} aria-label={home ? `${home.name}. Choose another home` : "Any home. Choose one of yours"} className={filter.trigger}>
            {home
              ? <span className={styles.photo}><HomePhotoView home={home} label={false} photo={home.photos[0]} sizes="40px" /></span>
              : <Icon name="home" size={20} />}
            <span className={styles.name}>{home?.name ?? "Any home"}</span>
            <Icon name="chevron-down" size={18} />
          </button>
          {home ? (
            <button
              aria-label="Clear home"
              className={filter.clear}
              onClick={(event) => { event.currentTarget.parentElement?.querySelector<HTMLElement>("[aria-expanded]")?.focus({ preventScroll: true }); onPick(null); }}
              type="button"
            >
              <Icon name="close" size={16} />
            </button>
          ) : null}
        </>
      )}
    >
      {(close) => <Homes close={close} onPick={onPick} />}
    </Popover>
  );
}

function Homes({ close, onPick }: { close: () => void; onPick: (id: string | null) => void }) {
  const { home, homes } = useSearch();
  useCloseOnBack(close);
  return (
    <>
      <button aria-current={!home || undefined} className={`menu-item ${styles.any}`} onClick={() => { onPick(null); close(); }} role="menuitem" type="button">
        <Icon name="home" size={22} /><span>Any home</span>{home ? null : <Icon name="check" size={20} />}
      </button>
      <div className="menu-line" />
      {homes.map((one) => (
        <button
          aria-current={one === home || undefined}
          className={`menu-item ${styles.home}`}
          key={one.id}
          onClick={() => { onPick(one.id); close(); }}
          role="menuitem"
          type="button"
        >
          <HomeLine home={one}>{one.ready ? null : <span className="meta">Not ready for invites</span>}</HomeLine>
          {one === home ? <Icon name="check" size={20} /> : null}
        </button>
      ))}
    </>
  );
}
