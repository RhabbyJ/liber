"use client";

import type { LoiTerms } from "@liber/validators/src/loi-terms";
import { exactMoney, listOf } from "../../lib/format";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { nameOf } from "./fields";
import styles from "./letter.module.css";
import { changesOf } from "./proposal";
import type { Draft } from "./use-draft";

/** Somebody wrote in the same letter in two places. Neither is thrown away silently: they say which one goes on. */
export function Elsewhere({ draft: { elsewhere, settle, terms } }: { draft: Draft }) {
  if (!elsewhere) return null;
  const apart = changesOf(terms, elsewhere.terms);
  return (
    <Dialog open title="You changed this letter in another tab or on another device">
      <DialogBody>
        {/* It opens while somebody types. The keyboard starts at the question, so that their next key does not answer it. */}
        <p className={styles.question} data-focus="" tabIndex={-1}>{apart.length ? `The two are different in ${listOf(apart.map(nameOf))}. Which one do you want to go on with?` : "Which one do you want to go on with?"}</p>
        {apart.includes("price") ? <p className="soft">Here the price is {priceOf(terms)}, there it is {priceOf(elsewhere.terms)}.</p> : null}
      </DialogBody>
      <DialogFoot>
        <button className="button secondary" onClick={() => settle("there")} type="button">The other one</button>
        <button className="button" onClick={() => settle("here")} type="button">This one</button>
      </DialogFoot>
    </Dialog>
  );
}

const priceOf = ({ price }: LoiTerms) => (price ? exactMoney(price / 100) : "not filled in");
