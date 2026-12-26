import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { Tour } from "../../lib/tour-times";
import { chat } from "./browser.test-helper";
import { answerTour, type TourChange } from "./sync";
import { TourList } from "./tour-list";

type Answer = (change: TourChange) => Promise<unknown>;
const page = vi.hoisted(() => ({ answer: undefined as Answer | undefined, refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => page }));
vi.mock("./sync", () => ({ answerTour: vi.fn() }));
vi.mock("./tour-actions", async (original) => ({
  ...await original<object>(), TourTimes: ({ onAnswer }: { onAnswer: Answer }) => { page.answer = onAnswer; return null; },
}));

it("reads the page again after a refusal only when the tour is no longer what stands there", async () => {
  const tour: Tour = { by: "them", decidedBy: null, id: "tour", minutes: 60, slots: [{ at: "2027-01-02T18:00:00Z" }], startsAt: null, status: "PROPOSED" };
  const tours = [{ chat: chat("one", { home: { isPast: false, name: "120 Olive Street", photos: [] }, tours: [tour] } as object), tour }];
  renderToStaticMarkup(createElement(TourList, { moreHref: "/tours", page: { asOf: "2026-12-24T18:00:00.000Z", past: 0, tours } } as never));
  const timesRead = async (code: string) => {
    page.refresh.mockClear();
    vi.mocked(answerTour).mockResolvedValue({ code, message: "No." });
    expect(await page.answer!({ answer: "decline" })).toEqual({ code, message: "No." });
    return page.refresh.mock.calls.length;
  };
  // Without a login or a connection that would only lead away from it.
  for (const code of ["", "FAILED", "OTHER_PERSON", "RATE_LIMITED", "SIGNED_OUT", "UNAVAILABLE"]) expect([code, await timesRead(code)]).toEqual([code, 0]);
  for (const code of ["CONFLICT", "NOT_FOUND"]) expect([code, await timesRead(code)]).toEqual([code, 1]);
});
