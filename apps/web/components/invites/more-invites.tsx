import { listHref, MOST_STEPS } from "../../lib/invite-list";
import type { InviteList } from "../../server/invites/lists";
import { ShowMore } from "./show-more";

const LABELS = { open: "Show more of those you're in contact with", past: "Show more past invites", waiting: "Show more waiting invites" };

/** Under a part that goes on. */
export function MoreInvites({ homeId, list: { counts, part, rows }, path, steps }: { homeId?: string | null; list: Pick<InviteList, "counts" | "part"> & { rows: unknown[] }; path: string; steps: number }) {
  if (counts[part] <= rows.length) return null;
  return <ShowMore href={steps < MOST_STEPS ? listHref(path, { homeId, show: part, steps: steps + 1 }) : null} label={LABELS[part]} of={{ all: counts[part], shown: rows.length }} />;
}
