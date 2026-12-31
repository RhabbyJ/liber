import type { ReactNode } from "react";
import { Page } from "../ui/page";
import styles from "./legal.module.css";

type Part = { text: ReactNode; title: string };

/** Terms and privacy: plain sentences, one column, a heading for each question somebody comes with. */
export function Legal({ date, intro, parts, title }: { date: string; intro: string; parts: Part[]; title: string }) {
  return (
    <Page description={`Last changed on ${date}.`} title={title} width="narrow">
      <div className={styles.text}>
        <p>{intro}</p>
        {parts.map(({ text, title: heading }) => <section key={heading}><h2>{heading}</h2>{text}</section>)}
      </div>
    </Page>
  );
}
