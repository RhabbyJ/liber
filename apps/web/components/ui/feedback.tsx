import type { CSSProperties, ReactNode } from "react";
import { Icon, type IconName } from "../icon";

type Tone = "bad" | "good" | "info" | "wait";

const alertIcon: Record<Tone, IconName> = { bad: "info", good: "check", info: "info", wait: "clock" };

/** One message about this page or form. `action` is a single link or button. */
export function Alert({ action, children, live = false, title, tone = "info" }: {
  action?: ReactNode;
  children?: ReactNode;
  /** Announce it: for messages that appear after the page has loaded. */
  live?: boolean;
  title?: string;
  tone?: Tone;
}) {
  return (
    <div className="alert" data-tone={tone} role={live ? (tone === "bad" ? "alert" : "status") : undefined}>
      <Icon name={alertIcon[tone]} size={20} />
      <div>{title ? <strong>{title}</strong> : null}{title && children ? " " : null}{children}</div>
      {action}
    </div>
  );
}

/** Nothing here yet: what will be here, and the one thing to do about it. */
export function Empty({ actions, children, heading: Heading = "h2", icon, note, title }: {
  actions?: ReactNode;
  children?: ReactNode;
  /** `h1` where it is the only title of the page. */
  heading?: "h1" | "h2";
  icon?: IconName;
  /** A message with its own box, where a sentence is not enough. */
  note?: ReactNode;
  title: string;
}) {
  return (
    <div className="empty">
      {icon ? <Icon name={icon} size={40} strokeWidth={1.4} /> : null}
      <Heading>{title}</Heading>
      {children ? <p>{children}</p> : null}
      {note}
      {actions ? <div className="cluster">{actions}</div> : null}
    </div>
  );
}

/** A grey stand-in the size of what is loading. With `card` it is a whole white card, with lines in it where its text will be. */
export function Skeleton({ card = false, height, radius, width }: { card?: boolean; height: number | string; radius?: number | string; width?: number | string }) {
  const style: CSSProperties = { borderRadius: radius, height, width };
  return <span aria-hidden="true" className="skeleton" data-card={card ? "" : undefined} style={style} />;
}

/** The skeleton of an ordinary page: heading, then rows. For loading.tsx files. Give it the title when it is always the same. */
export function PageSkeleton({ rows = 4, title, width = "default" }: { rows?: number; title?: string; width?: "default" | "narrow" | "wide" }) {
  return (
    <div aria-busy="true" className={`page${width === "default" ? "" : ` ${width}`}`} role="status">
      <span className="visually-hidden">Loading</span>
      <div className="stack loose">
        {title ? <h1>{title}</h1> : <Skeleton height={40} width="min(320px, 70%)" />}
        <div className="stack">
          {Array.from({ length: rows }, (_, index) => <Skeleton card height={96} key={index} />)}
        </div>
      </div>
    </div>
  );
}

/** A colored dot and a plain word. */
export function Status({ children, tone }: { children: ReactNode; tone?: "bad" | "good" | "wait" }) {
  return <span className="status" data-tone={tone}>{children}</span>;
}
