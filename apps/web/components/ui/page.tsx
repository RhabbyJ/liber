import type { ReactNode } from "react";
import { Icon } from "../icon";
import { SiteFooter } from "../shell/footer";
import { BackLink } from "./back-link";

/** The frame of every page that is not a full-screen workspace: one width, one heading, the footer. */
export function Page({ actions, back, children, description, tabs, title, width = "default" }: {
  actions?: ReactNode;
  back?: { href: string; label: string };
  children: ReactNode;
  description?: ReactNode;
  tabs?: ReactNode;
  /** Leave out when the page brings its own h1. */
  title?: ReactNode;
  width?: "default" | "narrow" | "wide";
}) {
  return (
    <div className={`page${width === "default" ? "" : ` ${width}`}`}>
      {back ? (
        <BackLink href={back.href}><Icon name="chevron-left" size={20} />{back.label}</BackLink>
      ) : null}
      {title ? (
        <header className="page-head">
          <div className="page-head-text">
            <h1>{title}</h1>
            {description ? <p>{description}</p> : null}
          </div>
          {actions ? <div className="page-head-actions">{actions}</div> : null}
        </header>
      ) : null}
      {tabs}
      {children}
      <SiteFooter />
    </div>
  );
}
