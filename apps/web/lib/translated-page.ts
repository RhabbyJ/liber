/**
 * A browser that translates the page takes the words out of it and puts <font> elements in their place. React still holds the
 * words it has written: a change to them stays unseen, and taking them away fails, which ends the whole page
 * (facebook/react#11538). So they go back to their place just before React touches them, and are translated again.
 */
export function mendTranslatedPages() {
  const standIns = new WeakMap<Node, ChildNode>();
  const taken = new WeakSet<Node>();
  let isTranslated = false;
  new MutationObserver((changes) => {
    for (const { addedNodes, nextSibling, previousSibling, removedNodes } of changes) {
      for (const words of removedNodes) {
        if (words.nodeType !== Node.TEXT_NODE) continue;
        const font = [...addedNodes, previousSibling, nextSibling].find((one) => one?.nodeName === "FONT" && !taken.has(one));
        if (!font) continue;
        taken.add(font);
        standIns.set(words, font as ChildNode);
        if (!isTranslated) putBackBeforeChanges(standIns);
        isTranslated = true;
      }
    }
  }).observe(document, { childList: true, subtree: true });
}

/** Only for a page that is being translated. On all others the browser's own methods stay as they are. */
function putBackBeforeChanges(standIns: WeakMap<Node, ChildNode>) {
  function putBack(words: Node | null) {
    const font = words && !words.parentNode ? standIns.get(words) : undefined;
    if (font?.parentNode) font.replaceWith(words!);
  }
  const { insertBefore, removeChild } = Node.prototype;
  Node.prototype.insertBefore = function <T extends Node>(this: Node, node: T, next: Node | null) {
    putBack(next);
    return insertBefore.call(this, node, next?.parentNode === this ? next : null) as T;
  };
  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T) {
    putBack(child);
    return child.parentNode === this ? removeChild.call(this, child) as T : child;
  };
  const written = Object.getOwnPropertyDescriptor(Node.prototype, "nodeValue")!;
  Object.defineProperty(Node.prototype, "nodeValue", { ...written, set(this: Node, text: string | null) { putBack(this); written.set!.call(this, text); } });
}
