import { describe, expect, it } from "vitest";
import { unavailable } from "../../server/core/errors";
import { explain } from "./failure";

const withDigest = (digest: unknown) => Object.assign(new Error("password of maya@liber.test is hunter2"), { digest });

describe("what a failed page says", () => {
  it("gives the number of an unexpected failure, and nothing of its message", () => {
    const failure = explain(withDigest("3141592653"));
    expect(failure).toMatchObject({ reference: "3141592653", title: "Something went wrong", unexpected: true });
    expect(JSON.stringify(failure)).not.toContain("hunter2");
  });

  it("knows an outage by what the server puts on it, and shows no number for it", () => {
    const failure = explain(withDigest(unavailable().digest));
    expect(failure.title).toBe("LiberDoor can't be reached right now");
    expect(failure.reference).toBeUndefined();
    expect(failure.unexpected).toBeUndefined();
  });

  it("speaks of the connection first when there is none", () => {
    expect(explain(withDigest(unavailable().digest), false).title).toBe("You're offline");
  });

  it("knows an answer that ended in the middle, or a script that did not arrive, in the words of every browser", () => {
    for (const words of ["Failed to load chunk /_next/static/chunks/12.js from module 7", "Connection closed.", "The connection was unexpectedly closed.", "network error", "Load failed", "Error in input stream"]) {
      const failure = explain(new Error(words));
      expect([failure.title, failure.unexpected]).toEqual(["This page didn't load completely", undefined]);
    }
  });

  it("stands anything that is thrown", () => {
    for (const thrown of [null, undefined, "text", 5, { digest: 7 }, { digest: "not an error" }, withDigest(7)]) {
      expect(explain(thrown)).toMatchObject({ reference: undefined, title: "Something went wrong" });
    }
  });
});
