import { Fragment } from "react";
import { besideStreet } from "../../lib/format";
import type { HomeFacts } from "../../lib/home-facts";
import { placeText } from "../../lib/home-text";
import styles from "./where.module.css";

/** Longer parts, a street mostly, may break. */
const SHORT = 20;

/** An address in one line, or what kind of home it is where, while it has none. "Unit 1204-B" and "CA 91104" stay in one piece. */
export function Where({ home }: { home: Pick<HomeFacts, "address" | "city" | "name" | "state" | "zip"> }) {
  const place = placeText(home);
  if (!home.address || !place) return home.name;
  const parts = besideStreet(`${home.address}, ${place}`).split(", ");
  return parts.map((part, index) => (
    <Fragment key={index}>
      {index ? " " : ""}
      <span className={part.length > SHORT ? undefined : styles.short}>{part}{index < parts.length - 1 ? "," : ""}</span>
    </Fragment>
  ));
}
