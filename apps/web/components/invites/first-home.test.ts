import { describe, expect, it } from "vitest";
import type { HomeChoice } from "../../server/invites/compose";
import { firstHome } from "./first-home";

const choice = (id: string, free: boolean) => ({ free, home: { id } }) as HomeChoice;
const form = { homeId: "best", homes: [choice("best", true), choice("other", true), choice("open", false)] };

describe("the home an invite starts with", () => {
  it("is the one in the address, also when another fits better", () => {
    expect(firstHome(form, "other")).toEqual({ chosen: "other", missing: null });
    expect(firstHome(form, null)).toEqual({ chosen: "best", missing: null });
  });

  it("is none when that one cannot be offered, and says which", () => {
    expect(firstHome(form, "open")).toEqual({ chosen: null, missing: form.homes[2] });
    expect(firstHome(form, "archived")).toEqual({ chosen: null, missing: "gone" });
    expect(firstHome({ homeId: null, homes: [] }, null)).toEqual({ chosen: null, missing: null });
  });
});
