import { hasContactDetails, OPENINGS } from "@liber/validators";
import { expect, it } from "vitest";
import { askFor } from "./ask-for";

it("asks for times where a tour is offered, and nowhere else", () => {
  const asks = OPENINGS.filter(({ value }) => /when/i.test(askFor(value, "Maya").placeholder)).map(({ value }) => value);
  expect(asks).toEqual(["SELLER_PRIVATE_VIEWING"]);
  expect(askFor("SELLER_PRIVATE_VIEWING", "Maya").hint).toContain("Maya");
});

it.each(["Sat 12/26 10am-1pm, Sun 12/27 2pm-5pm", "12/26/2026 10:00-12:00", "Any evening after 5"])("lets %s through, which is no phone number", (text) => {
  expect(hasContactDetails(text)).toBe(false);
});
