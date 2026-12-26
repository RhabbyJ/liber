"use client";

import { explain, useAnotherTry } from "../../../../../components/guest/failure";
import { ComposeNotice } from "../../../../../components/invites/compose-notice";

/** Inside the overlay, so what is underneath stays as it was. */
export default function InviteError({ error, retry }: { error: unknown; retry: () => void }) {
  const { again, isOnline, isTrying } = useAnotherTry(error, retry);
  const { text, title, unexpected } = explain(error, isOnline);
  return (
    <ComposeNotice
      actions={<button aria-disabled={isTrying || undefined} className="button" data-busy={isTrying ? "" : undefined} onClick={again} type="button">Try again</button>}
      icon="info"
      title={unexpected ? "This didn't load" : title}
    >
      {text} Nothing was sent.
    </ComposeNotice>
  );
}
