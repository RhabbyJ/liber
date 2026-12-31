import { afterEach, describe, expect, it, vi } from "vitest";
import { firstName } from "./person";
import { isOneWord, normalizeSignupName, publicNamePreview } from "./public-identity";

describe("limited name identity", () => {
  it("gives the first name for the middle of a sentence", () => expect(["Maya R.", "Anne-Marie O.", "Member"].map((name) => firstName({ name }))).toEqual(["Maya", "Anne-Marie", "Member"]));

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it.each([[" Julie  PrivateSurname ", "Julie P."], ["José María García", "José G."], ["李 明", "李 明."], ["Anne-Marie O’Connor", "Anne-Marie O."], ["राहुल सिंह", "राहुल सिं."]])("limits %s to first name and last initial", (name, label) => {
    expect(publicNamePreview(name)).toBe(label);
  });
  it.each([["Julie", true], [" Julie ", true], ["Anne-Marie", true], ["Julie P", false], ["李 明", false], ["", true]])("knows whether %s is one word", (name, isOne) => expect(isOneWord(name)).toBe(isOne));
  it.each(["", " ", "Julie <script>", "Julie 123", "A".repeat(161) + " Smith"])("rejects invalid signup names %s", (name) => {
    expect(normalizeSignupName(name)).toBeNull();
  });

  it.each([
    ["Julie P", "Julie P."],
    ["Julie\t Smith", "Julie S."],
    ["John Smith Jr.", "John S."],
    ["Henry Ford III", "Henry F."],
    ["Mary Jr", "Mary J."],
    ["José Núñez", "José N."],
    ["Dr. Bob Smith-Jones", "Bob S."],
    ["mrs Ana Ruiz Jr.", "Ana R."],
    ["Dr. Smith", "Dr. S."],
    ["Dr. Smith Jr.", "Dr. S."],
    ["John smith", "John S."],
    ["john smith", "John S."],
    ["émile zola", "Émile Z."],
  ])("derives the surname initial for %j", (name, label) => {
    expect(publicNamePreview(name)).toBe(label);
  });

  it.each([["Julie", "Julie"], ["julie", "Julie"], ["李明", "李明"], ["Anne-Marie", "Anne-Marie"], ["Dr.", "Dr."]])("shows a name of one word as it is: %s", (name, label) => {
    expect(normalizeSignupName(name)).toBe(name);
    expect(publicNamePreview(name)).toBe(label);
  });

  it.each([
    ["leading combining mark", "́Julie Smith"],
    ["surname starting with a mark", "Julie ́Smith"],
    ["stacked marks", `Julie S${"̶".repeat(5)}mith`],
    ["invisible separator", "Julie​Smith Doe"],
    ["a single word with stacked marks", `S${"̶".repeat(5)}mith`],
    ["two-word name over the limit", `${"A".repeat(80)} ${"B".repeat(80)}`],
  ])("rejects %s at the name boundary", (_label, name) => {
    expect(normalizeSignupName(name)).toBeNull();
    expect(publicNamePreview(name)).toBeNull();
  });

  it("accepts the 160-character boundary", () => {
    expect(normalizeSignupName(`${"A".repeat(80)} ${"B".repeat(79)}`)).not.toBeNull();
  });

  it("works in supported browsers without Intl.Segmenter, and so do the initials", async () => {
    vi.stubGlobal("Intl", Object.create(Intl, { Segmenter: { value: undefined } }));
    vi.resetModules();
    const [identity, avatar] = [await import("./public-identity"), await import("./avatar-variant")];
    expect(identity.publicNamePreview("Julie Smith")).toBe("Julie S.");
    expect(avatar.avatarInitials("Julie S.")).toBe("JS");
  });
});
