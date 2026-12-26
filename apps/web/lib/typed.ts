type Box = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** Where something was typed or chosen on the page that is open. */
const boxes = new Set<Box>();
let page = "";

if (typeof window !== "undefined") {
  window.addEventListener("input", ({ target }) => {
    const box = target as Box;
    // A choice outside a form counts at once, and so does a search: nothing of that is lost.
    if (!box.form && /^(checkbox|radio|range|search|select-one)$/.test(box.type)) return;
    if (page !== location.pathname) boxes.clear();
    page = location.pathname;
    boxes.add(box);
  }, { capture: true, passive: true });
}

/**
 * Whether something that was typed or chosen on this page still stands there. Nobody is taken away from that without being
 * asked. A message that was sent has left its box.
 */
export const typedHere = () => page === location.pathname && [...boxes].some((box) => box.isConnected && box.value !== "");
