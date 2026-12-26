import { Skeleton } from "../ui/feedback";
import { DetailBar } from "../ui/overlay";
import { Page } from "../ui/page";
import { WriterSkeleton } from "./writer-skeleton";

// Only for loading.tsx files: the frame of a page belongs to the server.

/** One letter while it loads. Whose it is, is not known yet, so the way back leads to all of them. */
export function LetterSkeleton() {
  return (
    <Page width="wide">
      <DetailBar back={{ href: "/messages", label: "Messages" }} />
      <WriterSkeleton />
    </Page>
  );
}

/** The list: homes, and what is written about each. */
export function ListSkeleton() {
  return (
    <Page title="Letters of intent" width="wide">
      <div aria-busy="true" className="stack loose" role="status">
        <span className="visually-hidden">Loading</span>
        {[0, 1].map((home) => <div className="stack" key={home}><Skeleton height={54} width="min(320px, 80%)" /><Skeleton card height={180} /></div>)}
      </div>
    </Page>
  );
}
