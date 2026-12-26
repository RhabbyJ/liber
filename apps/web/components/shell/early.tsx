"use client";

import { useEffect } from "react";
import { doEarlyAgain } from "../../lib/early";

/** The first scripts are there. Last on the page, so that every other part is ready for it. */
export function Early() {
  useEffect(() => { if (window.early) doEarlyAgain(window.early); }, []);
  return null;
}
