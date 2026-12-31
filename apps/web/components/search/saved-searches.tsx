"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { countOf, number } from "../../lib/format";
import { useFreshPage } from "../../lib/fresh-page";
import { summaryOf } from "../../lib/search-words";
import type { SavedMark, SavedMarks, SavedSearchFacts } from "../../server/search/saved-searches";
import { Dialog } from "../ui/dialog";
import { Empty } from "../ui/feedback";
import { toast } from "../ui/toast";
import { sayDeleted, SearchForm } from "./save-search";
import { searchKept, useSavedMarks } from "./saved-marks";
import styles from "./saved-searches.module.css";

const ALERT_TEXTS: Record<SavedMark["alert"], string> = { DAILY: "Daily alerts", INSTANT: "Instant alerts", OFF: "No alerts" };

/** The seller's saved searches: what is new in each, and how often they hear about it. */
export function SavedSearches({ searches }: { searches: SavedMarks<SavedSearchFacts> }) {
  const router = useRouter();
  const marks = useSavedMarks(searches);
  const here = marks.filter((mark) => "asks" in mark);
  // Saved on the map meanwhile, or brought back: only the server knows what is new in it.
  const unknown = marks.length > here.length;
  useEffect(() => { if (unknown) router.refresh(); }, [router, searches, unknown]);
  // An alert is a number here as well, and whoever comes back from one of them has seen who was new in it.
  useFreshPage({ asOf: searches.asOf, matters: ({ kind }) => kind === "notification" });

  const [open, setOpen] = useState(false);
  const [edited, setEdited] = useState<SavedSearchFacts | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const next = useRef<string | null>(null);
  // The keyboard goes on at the row that takes the place of the deleted one.
  useEffect(() => {
    if (next.current === null) return;
    (box.current!.querySelector<HTMLElement>(`[data-id="${next.current}"] :is(a, button)`) ?? box.current!.querySelector("a"))?.focus();
    next.current = null;
  }, [here.length]);

  return (
    <div ref={box}>
      {here.length ? (
        <ul className={`rows ${styles.list}`}>
          {here.map((search) => (
            <li className="row" data-id={search.id} key={search.id}>
              <SearchText search={search} />
              <button aria-haspopup="dialog" aria-label={`Edit ${search.name}`} className="button secondary sm" onClick={() => { setEdited(search); setOpen(true); }} type="button">Edit</button>
            </li>
          ))}
        </ul>
      ) : unknown ? null : (
        <Empty actions={<Link className="button" href="/">Find buyers</Link>} icon="bookmark" title="No saved searches yet">
          Save a search on the map, and LiberDoor tells you when new buyers fit it.
        </Empty>
      )}
      <Dialog onClose={() => setOpen(false)} open={open} title="Saved search">
        {edited ? (
          <SearchForm
            key={edited.id}
            mark={edited}
            onDelete={() => {
              const at = here.findIndex(({ id }) => id === edited.id);
              next.current = (here[at + 1] ?? here[at - 1])?.id ?? "";
              setOpen(false);
              sayDeleted(edited);
            }}
            onDone={(kept) => { setOpen(false); searchKept(kept); toast("Saved", undefined, kept.id); }}
            query={edited.key}
            searchKey={edited.key}
          />
        ) : null}
      </Dialog>
    </div>
  );
}

function SearchText({ search: { alert, asks, fresh, gone, key, name, total } }: { search: SavedSearchFacts }) {
  const summary = summaryOf(asks, name);
  return (
    <div className="row-text">
      <strong>{gone ? name : <Link className="row-link" href={`/?${[key, fresh ? "sort=changed" : ""].filter(Boolean).join("&")}`}>{name}</Link>}</strong>
      {gone ? <span className="soft">The home or the place it was made for is not on LiberDoor anymore.</span> : summary ? <span className="soft">{summary}</span> : null}
      {gone ? null : <span className="meta">{countOf(total, "buyer")} · {fresh ? <><strong className={styles.fresh}>{number(fresh)} new</strong> · </> : null}{ALERT_TEXTS[alert]}</span>}
    </div>
  );
}
