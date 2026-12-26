"use client";

import type { LoiOwnCosts } from "@liber/validators/src/loi-terms";
import type { ReactNode } from "react";
import type { Writing } from "../../server/loi/read";
import type { EditProps } from "./edit-parts";
import { Editor } from "./editor";
import { Elsewhere } from "./elsewhere";
import { FirstLetter } from "./first-letter";
import type { LetterState } from "./types";
import { useDraft } from "./use-draft";

export type WriterProps = {
  about: EditProps["about"];
  /** The home the letter is about, already rendered. */
  aboutHome: ReactNode;
  conversationId: string;
  /** It answers the other person. Otherwise it begins the exchange, or begins it again. */
  counter: boolean;
  homeId: string;
  letterId: string;
  own: LoiOwnCosts;
  sequence: number;
  /** "mine": it answers a version. "theirs": it takes the place of one's own. Anything else begins something new. */
  state: LetterState;
  writing: Writing;
};

/** Everything somebody writes in a letter happens in here, and is saved while they do. */
export function Writer(letter: WriterProps) {
  const { about: { role }, conversationId, counter, letterId, sequence, state, writing: { base, terms, version } } = letter;
  const draft = useDraft(conversationId, { base, letterId, role, sequence, terms, version });
  const title = state === "theirs" ? `Correct your ${counter ? "counter" : "letter"}` : counter ? "Your counter" : "Your new letter";
  return (
    <>
      {base ? <Editor {...letter} draft={draft} key={`${letterId}-${sequence}`} title={title} /> : <FirstLetter {...letter} draft={draft} />}
      <Elsewhere draft={draft} />
    </>
  );
}
