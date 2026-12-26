import { Skeleton } from "../ui/feedback";

/** Filters and rows of a list of the admins while it loads. */
export function ListSkeleton() {
  return (
    <div aria-busy="true" className="stack" role="status">
      <span className="visually-hidden">Loading</span>
      <Skeleton height={44} width="min(420px, 100%)" />
      <Skeleton height={24} width={120} />
      <Skeleton card height={560} />
    </div>
  );
}
