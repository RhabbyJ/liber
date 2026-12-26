"use client";

import Link from "next/link";
import { explain, useAnotherTry } from "../components/guest/failure";
import { MessagePage } from "../components/guest/message-page";

/** In the place of a page that failed, with the navigation still around it. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const { again, isOnline, isTrying } = useAnotherTry(error, retry);
  const { reference, text, title, unexpected } = explain(error, isOnline);
  return (
    <MessagePage
      action={<button aria-disabled={isTrying || undefined} className="button" data-busy={isTrying ? "" : undefined} onClick={again} type="button">Try again</button>}
      live
      title={title}
    >
      <p>{text}</p>
      {unexpected ? (
        <p className="meta">If it happens again, <Link className="link" href="/how-it-works#help">write to us</Link>{reference ? ` and mention ${reference}` : null}.</p>
      ) : null}
    </MessagePage>
  );
}
