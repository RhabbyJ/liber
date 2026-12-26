/** Which changes of the address are steps of their own for Back. While a filter is open, everything tried in it is one. */
export function createSteps() {
  let filter: "closed" | "open" | "tried" = "closed";
  return {
    /** Somebody went back or forward: what comes next is a step after the one they went to. */
    back() { if (filter === "tried") filter = "open"; },
    edit(open: boolean) { filter = open ? "open" : "closed"; },
    /** Whether this change takes the place of the last step. `quiet` ones, such as moving the map, always do. */
    replaces(quiet: boolean) {
      const replace = quiet || filter === "tried";
      if (!quiet && filter === "open") filter = "tried";
      return replace;
    },
  };
}
