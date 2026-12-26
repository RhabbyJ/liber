import { BRAND_MARK } from "../../lib/brand";

/** The mark: a home in an open book. "Liber" is Latin for book. */
export function BrandMark() {
  return (
    <svg aria-hidden="true" className="brand-mark" viewBox="2 6 28 23.4">
      <path d={BRAND_MARK} fillRule="evenodd" />
    </svg>
  );
}
