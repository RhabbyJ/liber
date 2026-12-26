import type { ReactNode } from "react";
import { Skeleton } from "../ui/feedback";
import styles from "./auth-page.module.css";
import forms from "./fields.module.css";

type Props = {
  children?: ReactNode;
  description?: ReactNode;
  /** Over the page somebody is on, in a panel, instead of in the frame. */
  over?: boolean;
  title: ReactNode;
};

/** A title, a line about it, and the form. */
export function AuthPage({ children, description, over = false, title }: Props) {
  return (
    <div className={over ? styles.over : undefined}>
      <header className={styles.head}>
        <h1>{title}</h1>
        {description ? <p className="soft">{description}</p> : null}
      </header>
      {children}
    </div>
  );
}

const HEIGHTS = { code: 56, hinted: 44, plain: 44 };

/** The same while its form is on the way: everything stands where it will be. */
export function AuthLoading({ fields, lines = 0, ...page }: Omit<Props, "children"> & { fields: (keyof typeof HEIGHTS)[]; lines?: number }) {
  return (
    <AuthPage {...page}>
      <div aria-busy="true" className={forms.form} role="status">
        <span className="visually-hidden">Loading</span>
        {fields.map((kind, index) => (
          <div className="field" key={index}>
            <Skeleton height={20} width={120} />
            <Skeleton height={HEIGHTS[kind]} />
            {kind === "hinted" ? <Skeleton height={20} width="70%" /> : null}
          </div>
        ))}
        <Skeleton height={48} />
      </div>
      <div className={forms.foot}>{Array.from({ length: lines }, (_, index) => <p key={index} />)}</div>
    </AuthPage>
  );
}
