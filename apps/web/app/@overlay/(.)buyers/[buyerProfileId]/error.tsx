"use client";

import { BuyerNotice } from "../../../../components/buyer/buyer-notice";
import { explain, useAnotherTry } from "../../../../components/guest/failure";

/** Inside the overlay, so what is underneath stays as it was. */
export default function BuyerError({ error, retry }: { error: unknown; retry: () => void }) {
  const { again, isOnline, isTrying } = useAnotherTry(error, retry);
  const { text, title, unexpected } = explain(error, isOnline);
  return (
    <BuyerNotice
      actions={<button aria-disabled={isTrying || undefined} className="button" data-busy={isTrying ? "" : undefined} onClick={again} type="button">Try again</button>}
      icon="info"
      title={unexpected ? "This buyer didn't load" : title}
    >
      {text}
    </BuyerNotice>
  );
}
