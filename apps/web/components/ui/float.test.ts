import { afterEach, expect, it, vi } from "vitest";
import { putAt } from "./float";

afterEach(() => vi.unstubAllGlobals());

/** Inside of a part that holds everything fixed, 404 to the right and scrolled 3000 up. */
function panel() {
  const style = { left: "", top: "" };
  return { getBoundingClientRect: () => ({ left: parseFloat(style.left) + 404, top: parseFloat(style.top) - 3_000 }), style } as unknown as HTMLElement;
}

it("puts a panel where it belongs, also in browsers that have no popovers", () => {
  const old = panel();
  vi.stubGlobal("HTMLElement", class {});
  putAt(old, 900, 120);
  expect(old.getBoundingClientRect()).toEqual({ left: 900, top: 120 });

  const today = panel();
  vi.stubGlobal("HTMLElement", class { showPopover() {} });
  putAt(today, 900, 120);
  expect(today.style).toEqual({ left: "900px", top: "120px" });
});
