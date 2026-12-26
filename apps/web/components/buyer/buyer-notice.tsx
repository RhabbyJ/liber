import Link from "next/link";
import type { ComponentProps } from "react";
import { Empty } from "../ui/feedback";
import { BuyerBar } from "./buyer-bar";
import styles from "./buyer-notice.module.css";

/** One thing to say instead of a buyer, with the way back still on top. No <Page>: its footer runs on the server only, and the error page needs this too. */
export function BuyerNotice({ note, ...what }: Omit<ComponentProps<typeof Empty>, "heading">) {
  return (
    <div className="page wide">
      <BuyerBar />
      <Empty {...what} heading="h1" note={note ? <div className={styles.note}>{note}</div> : null} />
    </div>
  );
}

/**
 * The one answer for a buyer somebody may not open: never published, paused, suspended, blocked or made up. Nobody can
 * tell from it which of these it is, also when it takes the place of a page that was open.
 */
export function NotAvailable() {
  return (
    <BuyerNotice actions={<Link className="button secondary" href="/">Go to the map</Link>} icon="search" title="This buyer isn't available">
      They may have stopped looking, or the link isn&apos;t right.
    </BuyerNotice>
  );
}
