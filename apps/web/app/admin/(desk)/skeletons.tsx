import { Skeleton } from "../../../components/ui/feedback";

export const NumbersSkeleton = () => (
  <div aria-busy="true" className="stack" role="status">
    <span className="visually-hidden">Loading</span>
    {[164, 260, 164].map((height, index) => <Skeleton height={height} key={index} />)}
  </div>
);
