import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { BrandMark } from "../shell/brand";
import styles from "./auth-page.module.css";

/**
 * Around every page on the way in, like Zillow's: the form in a calm column, a photo beside it, on phones only the form.
 * It is their layout.tsx, so it stands at once and stays while the form is still on its way.
 * `data-fixed-page` keeps no room for a scroll bar, so the photo reaches the edge of the window.
 */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className={styles.page} data-alone="" data-fixed-page="">
      <div className={styles.side}>
        <Link aria-label="Liber, back to the map" className={`brand ${styles.brand}`} href="/">
          <BrandMark />Liber
        </Link>
        <div className={styles.body}>{children}</div>
      </div>
      {/* Phones never show the photo: 1vw makes them load a stamp of it at most. */}
      <div className={styles.photo}><div><Image alt="" fetchPriority="high" fill loading="eager" sizes="(max-width: 767px) 1vw, (max-width: 1007px) and (max-height: 500px) 1vw, 60vw" src="/images/homes/auth-hero.webp" /></div></div>
    </div>
  );
}
