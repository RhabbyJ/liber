import { Skeleton } from "../../../components/ui/feedback";

export const NumbersSkeleton = () => (
  <div aria-busy="true" className="stack" role="status">
    <span className="visually-hidden">Loading</span>
    {Array.from({ length: 8 }, (_, index) => <Skeleton height={44} key={index} />)}
  </div>
);
