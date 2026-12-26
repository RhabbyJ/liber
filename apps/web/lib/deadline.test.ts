import { afterEach, describe, expect, it, vi } from "vitest";
import { deadline } from "./deadline";

const { any } = AbortSignal;
afterEach(() => { AbortSignal.any = any; });

describe.each(["with", "without"])("a deadline in browsers %s AbortSignal.any", (known) => {
  const prepare = () => { if (known === "without") AbortSignal.any = undefined as unknown as typeof any; };

  it("ends by itself", async () => {
    prepare();
    const signal = deadline(10, new AbortController().signal);
    expect(signal.aborted).toBe(false);
    await vi.waitFor(() => expect(signal.aborted).toBe(true));
    expect(signal.reason.name).toBe("TimeoutError");
  });

  it("ends with the other signal, also when that is over already", () => {
    prepare();
    const leaving = new AbortController();
    const signal = deadline(10_000, leaving.signal);
    leaving.abort(new Error("gone"));
    expect(signal.reason.message).toBe("gone");
    expect(deadline(10_000, leaving.signal).aborted).toBe(true);
  });
});
