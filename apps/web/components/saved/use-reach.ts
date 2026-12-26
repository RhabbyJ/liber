import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * With the arrows somebody may go on past the last row of a list that shows only its beginning. When they come back, the
 * list grows as far as the buyer they saw last. `ids`: everybody on the list; `shown`: how many of them it shows.
 */
export function useReach(ids: string[], shown: number, grow: (id: string, most: number) => void) {
  const pathname = usePathname();
  const seen = useRef<string>(undefined);
  useEffect(() => {
    // While a buyer, or the form to invite one, lies over the list, the address is theirs.
    const [, place, id] = pathname.split("/");
    if (place === "buyers") seen.current = id;
    else if (place === "saved" && seen.current) {
      const at = ids.indexOf(seen.current);
      seen.current = undefined;
      if (at >= shown) grow(ids[at], at + 1);
    }
  });
}
