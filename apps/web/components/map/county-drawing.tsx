import type { ReactNode, Ref } from "react";
import { COUNTY } from "../../lib/map-county";
import { WHOLE_COUNTY, type Goal } from "../../lib/map-goal";
import styles from "./demand-map.module.css";
import { viewBoxOf } from "./outline";

/** Our own drawing of the county: the map until the streets have loaded, and all of it when they never do. */
export function CountyDrawing({ children, goal: { box, margin, maxZoom } = WHOLE_COUNTY, ref }: { children?: ReactNode; goal?: Goal; ref?: Ref<SVGSVGElement> }) {
  return (
    <svg
      aria-hidden="true"
      className={styles.base}
      preserveAspectRatio="xMidYMid meet"
      ref={ref}
      style={margin && { padding: `${margin.top}px ${margin.right}px ${margin.bottom}px ${margin.left}px` }}
      viewBox={viewBoxOf(box, maxZoom)}
    >
      <path className={styles.county} d={COUNTY.path} />
      {children}
    </svg>
  );
}
