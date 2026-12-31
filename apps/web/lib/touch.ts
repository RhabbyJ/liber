/** A finger instead of a mouse. A field that gets the focus there opens the keyboard, so nothing gets it by itself. */
export const touch = () => window.matchMedia("(hover: none) and (pointer: coarse)").matches;
