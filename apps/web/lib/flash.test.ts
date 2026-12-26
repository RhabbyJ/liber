import { describe, expect, it } from "vitest";
import { FLASH_COOKIE, readFlash } from "./flash";

describe("the message a redirect leaves behind", () => {
  it("is found among the other cookies", () => {
    expect(readFlash(`theme=x; ${FLASH_COOKIE}=${encodeURIComponent("You're logged out; see you.")}; other=1`)).toBe("You're logged out; see you.");
  });

  it("is nothing when there is none or it is broken, and never long", () => {
    for (const cookies of ["", "theme=x", `${FLASH_COOKIE}=`, `${FLASH_COOKIE}=%E0%A4`, `x${FLASH_COOKIE}=no`]) expect(readFlash(cookies)).toBeNull();
    expect(readFlash(`${FLASH_COOKIE}=${"a".repeat(900)}`)).toHaveLength(200);
  });
});
