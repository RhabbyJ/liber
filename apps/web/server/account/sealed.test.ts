import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seal, unseal } from "./sealed";
import { supportEmail, writeToUs } from "./support";

afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

describe("a note that somebody's browser keeps", () => {
  beforeEach(() => vi.stubEnv("AUTH_RATE_LIMIT_PEPPER", "a-secret-of-at-least-thirty-two-characters"));
  const note = { userId: "maya" };

  it("comes back as it was, for its own purpose only", () => {
    const sealed = seal("new-password", note, 60);
    expect(unseal("new-password", sealed)).toEqual(note);
    expect(unseal("waiting", sealed)).toBeNull();
  });

  it("is worth nothing after its time", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const sealed = seal("new-password", note, 60);
    vi.setSystemTime(Date.now() + 61_000);
    expect(unseal("new-password", sealed)).toBeNull();
  });

  it("can't be read, changed or written by anybody else", () => {
    const sealed = seal("new-password", note, 60);
    const bytes = Buffer.from(sealed, "base64url");
    expect(bytes.toString("latin1")).not.toContain("maya");
    const changed = Array.from(bytes, (byte, at) => Buffer.from(bytes.map((same, index) => (index === at ? byte ^ 1 : same))).toString("base64url"));
    for (const value of [undefined, "", ".", "nonsense", "A".repeat(40), sealed.slice(4), sealed.slice(0, -4), ...changed]) expect(unseal("new-password", value), String(value)).toBeNull();
    vi.stubEnv("AUTH_RATE_LIMIT_PEPPER", "another-secret-of-at-least-thirty-two-characters");
    expect(unseal("new-password", sealed)).toBeNull();
  });

  it("is not made without a real secret", () => {
    for (const secret of ["", "short"]) {
      vi.stubEnv("AUTH_RATE_LIMIT_PEPPER", secret);
      expect(() => seal("new-password", note, 60)).toThrow("AUTH_RATE_LIMIT_PEPPER");
    }
  });
});

describe("the address where a person answers", () => {
  it("is offered only when there is one", () => {
    for (const value of [undefined, "", "  ", "nobody", "help at liber.test"]) {
      vi.stubEnv("LIBER_SUPPORT_EMAIL", value);
      expect(supportEmail()).toBeNull();
      expect(writeToUs()).toBe("");
    }
    vi.stubEnv("LIBER_SUPPORT_EMAIL", " Help@Liber.test ");
    expect(supportEmail()).toBe("help@liber.test");
    expect(`This account is suspended.${writeToUs()}`).toBe("This account is suspended. Write to help@liber.test.");
  });
});
