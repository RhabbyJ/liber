"use client";

import { useCallback, useState } from "react";
import { useMedia } from "../../lib/use-media";
import { HomeLine } from "../home/home-line";
import { HomePhotoView } from "../home/photo";
import { Icon } from "../icon";
import { Dialog, DialogBody } from "../ui/dialog";
import { Popover } from "../ui/popover";
import filter from "./filter-menu.module.css";
import styles from "./home-menu.module.css";
import { PHONE, useCloseOnBack } from "./filter-menu";
import { useSearch } from "./search-context";

/** Which home is it about? Its price, its rooms and its place then fill the search. */
export function HomeMenu({ onPick }: { onPick: (id: string | null) => void }) {
  const { home, homes } = useSearch();
  const sheet = useMedia(PHONE);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  if (!homes.length) return null;

  const look = `${filter.filter} ${home ? filter.set : ""}`;
  const button = {
    "aria-label": home ? `${home.name}. Choose another home` : "Any home. Choose one of yours",
    children: (
      <>
        {home
          ? <span className={styles.photo}><HomePhotoView home={home} label={false} photo={home.photos[0]} sizes="40px" /></span>
          : <Icon name="home" size={20} />}
        <span className={styles.name}>{home?.name ?? "Any home"}</span>
        <Icon name="chevron-down" size={18} />
      </>
    ),
    className: filter.trigger,
  };
  const clear = home ? (
    <button
      aria-label="Clear home"
      className={filter.clear}
      data-stays=""
      onClick={(event) => { event.currentTarget.parentElement?.querySelector<HTMLElement>("[aria-expanded]")?.focus({ preventScroll: true }); onPick(null); }}
      type="button"
    >
      <Icon name="close" size={16} />
    </button>
  ) : null;

  if (sheet) {
    return (
      <div className={look}>
        <button {...button} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(true)} type="button" />
        {clear}
        <Dialog onClose={close} open={open} title="Your home">
          <DialogBody><div className={styles.sheet}><Homes close={close} onPick={onPick} /></div></DialogBody>
        </Dialog>
      </div>
    );
  }
  return (
    <Popover className={styles.homes} label="Which home?" role="menu" rootClassName={look} trigger={(props) => <><button {...props} {...button} />{clear}</>}>
      {(done) => <Homes close={done} onPick={onPick} role="menuitem" />}
    </Popover>
  );
}

function Homes({ close, onPick, role }: { close: () => void; onPick: (id: string | null) => void; role?: "menuitem" }) {
  const { home, homes } = useSearch();
  useCloseOnBack(close);
  return (
    <>
      <button aria-current={!home || undefined} className={`menu-item ${styles.any}`} onClick={() => { onPick(null); close(); }} role={role} type="button">
        <Icon name="home" size={22} /><span>Any home</span>{home ? null : <Icon name="check" size={20} />}
      </button>
      <div className="menu-line" />
      {homes.map((one) => (
        <button
          aria-current={one === home || undefined}
          className={`menu-item ${styles.home}`}
          key={one.id}
          onClick={() => { onPick(one.id); close(); }}
          role={role}
          type="button"
        >
          <HomeLine home={one}>{one.ready ? null : <span className="meta">Not ready for invites</span>}</HomeLine>
          {one === home ? <Icon name="check" size={20} /> : null}
        </button>
      ))}
    </>
  );
}
