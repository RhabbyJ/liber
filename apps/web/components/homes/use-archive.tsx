"use client";

import Link from "next/link";
import { useState } from "react";
import { listOf } from "../../lib/format";
import { agreedTo, endingLines, type Ending } from "../../lib/property-ending";
import { homeHref, lettersHref } from "../../lib/property-steps";
import { archiveHome, returnHome } from "../../server/homes/actions";
import { call } from "../ui/call";
import { Dialog, DialogBody, DialogFoot } from "../ui/dialog";
import { ActionForm, LeaveButton, SubmitButton } from "../ui/form";
import { useSending } from "../ui/sending";
import { toast, toastRefusal } from "../ui/toast";
import { Ends } from "./address-dialog";

/** Archives at once when nothing ends with it. Otherwise it first says what would. */
export function useArchive({ homeId, name, onDone }: { homeId: string; name: string; onDone?: () => void }) {
  const [ending, setEnding] = useState<Ending | null>(null);
  const [busy, send] = useSending();
  const agreed = ending?.letters.filter(({ state }) => state === "aligned").map((letter) => letter.name) ?? [];

  async function bringBack() {
    const result = await call(returnHome, { homeId });
    if (!result.ok) toastRefusal(result);
    else if (result.message) toast(result.message);
  }
  const done = (label: string) => toast("Home archived", { label, onClick: () => void bringBack() });
  /** What would end with it, or null once it is archived. */
  const goOn = (ask: Ending | null = null) => {
    setEnding(ask);
    if (!ask) onDone?.();
  };

  function archive() {
    if (busy) return;
    send(async (isHere) => {
      const result = await call(archiveHome, { homeId });
      if (!result.ok) return toastRefusal(result);
      const ask = result.data?.ask;
      // Nobody is there to answer the question, and nothing has happened.
      if (ask && !isHere()) return toast(`${name} isn't archived yet`, { href: homeHref(homeId), label: "Go back" });
      if (!ask) done("Undo");
      return () => goOn(ask);
    });
  }
  const agree: typeof archiveHome = async (previous, form) => {
    const result = await archiveHome(previous, form);
    // Here, so that somebody who has gone elsewhere hears it, too.
    if (result.ok && !result.data?.ask) done("Bring it back");
    return result;
  };

  return {
    archive,
    busy,
    dialog: ending ? (
      <Dialog onClose={() => setEnding(null)} open title={`Archive ${name}?`}>
        <ActionForm action={agree} fields={{ agreed: agreedTo(ending), homeId }} onSuccess={({ data }) => goOn(data?.ask)}>
          <DialogBody>
            <Ends lines={endingLines(ending)} />
            {agreed.length ? <p>Did {listOf(agreed, "or")} buy it? <Link className="link" href={lettersHref(homeId)}>Say so on the LOI</Link> instead. Then your buyer keeps the page of the home, and it goes to your archive as sold.</p> : null}
            <p>You can bring the home back later. What ended stays ended.</p>
          </DialogBody>
          <DialogFoot>
            <LeaveButton data-focus="" onClick={() => setEnding(null)} />
            <SubmitButton className="button danger" key={agreedTo(ending)}>Archive</SubmitButton>
          </DialogFoot>
        </ActionForm>
      </Dialog>
    ) : null,
  };
}
