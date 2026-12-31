import { afterEach, describe, expect, it, vi } from "vitest";
import { PEOPLE_PER_PAGE, peopleQuery } from "../../lib/admin-people";
import { CLOSED } from "../account/door";
import { audit } from "../audit";
import { publicIdentityCode } from "../public-identity";
import { buyer, home, person, seller, undone } from "../test/database";
import { testingOn } from "./fixtures.test-helper";
import { people, rolesText } from "./people";

afterEach(() => vi.unstubAllEnvs());

const names = async (params: Record<string, string>) => (await people(peopleQuery(params))).rows.map(({ person: { name } }) => name);

describe("looking for people", () => {
  it("finds them by part of the name, the address or the code others see", () => undone(async (tx) => {
    const zora = await person(tx, ["BUYER"], "Zora Quillfeather");
    await tx.user.update({ data: { email: "zq_100%@example.invalid" }, where: { id: zora } });
    await person(tx, ["BUYER"], "Zora Other");
    for (const q of ["quillf", "Quillfeather zora", "zq_100%", publicIdentityCode(zora), `#${publicIdentityCode(zora).slice(0, 8).toLowerCase()}`]) {
      expect([q, await names({ q })]).toEqual([q, ["Zora Quillfeather"]]);
    }
    // Signs that mean something to a database are only signs.
    expect(await names({ q: "zq%100" })).toEqual([]);
    expect(await names({ q: "zora nobody" })).toEqual([]);
  }));

  // The names of people write themselves in many ways, and the code stands on the page in groups of four.
  it("finds them however their name is typed", () => undone(async (tx) => {
    const [sean, hyphen] = [await person(tx, ["BUYER"], "Seán O’Quarrick"), await person(tx, ["BUYER"], "Zoë Quarrick-Vance")];
    const code = publicIdentityCode(sean).match(/.{4}/g)!.join(" ");
    for (const q of ["sean oquarrick", "Sean O'Quarrick", "seán o’q", "O'Quarrick, Sean", code, `sean ${code.toLowerCase()}`]) expect([q, await names({ q })]).toEqual([q, ["Seán O’Quarrick"]]);
    for (const q of ["zoe vance", "Zoë Q.", "quarrick vance", `${hyphen}@test`]) expect([q, await names({ q })]).toEqual([q, ["Zoë Quarrick-Vance"]]);
    // A word begins where a word begins, not in its middle.
    expect(await names({ q: "uarrick" })).toEqual([]);
  }));

  it("finds the owner of a home by its address", () => undone(async (tx) => {
    const owner = await seller(tx, "Qv Owner");
    await home(tx, owner, { addressLine1: "7731 Quillback Terrace", addressLine2: "Unit 4", city: "Pasadena", zip: "91104" });
    await home(tx, await seller(tx, "Qv Neighbor"), { addressLine1: "7733 Quillback Terrace", city: "Pasadena", zip: "91104" });
    for (const q of ["7731 quillback", "7731 Quillback Terrace, Unit 4, Pasadena", "quillback 91104 #4"]) expect([q, await names({ q })]).toEqual([q, ["Qv Owner"]]);
    expect((await names({ q: "Quillback Terrace" })).sort()).toEqual(["Qv Neighbor", "Qv Owner"]);
    // All of it belongs to one home, or to one name.
    expect(await names({ q: "7731 quillback owner" })).toEqual([]);
  }));

  it("shows somebody without a name by the address, and newest first", () => undone(async (tx) => {
    const first = await person(tx, ["BUYER"], "Qq First");
    await tx.user.update({ data: { createdAt: new Date(Date.now() - 60_000) }, where: { id: first } });
    const nameless = await person(tx, [], "x");
    await tx.user.update({ data: { email: "qq.nameless@example.invalid", name: null }, where: { id: nameless } });
    expect((await people(peopleQuery({ q: "qq" }))).rows).toMatchObject([
      { email: "qq.nameless@example.invalid", person: { name: "qq.nameless@example.invalid" }, roles: "No role yet", state: null }, { person: { name: "Qq First" }, roles: "Buyer" },
    ]);
  }));

  it("filters by role and by what is wrong", () => undone(async (tx) => {
    const [admin, shut, asking, held] = [await person(tx, ["ADMIN"], "Qz Admin"), await person(tx, ["BUYER"], "Qz Shut"), await person(tx, ["SELLER"], "Qz Asking"), await seller(tx, "Qz Held")];
    const [gone, hidden] = [await person(tx, ["BUYER"], "Qz Gone"), await buyer(tx, "Qz Hidden")];
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date(), suspendedReason: CLOSED }, where: { id: gone } });
    await tx.user.update({ data: { status: "SUSPENDED", suspendedAt: new Date(), suspendedReason: "x" }, where: { id: shut } });
    await tx.sellerAccess.upsert({ create: { reviewedAt: new Date(), status: "PENDING", userId: asking }, update: { reviewedAt: new Date(), status: "PENDING" }, where: { userId: asking } });
    await tx.sellerAccess.update({ data: { status: "SUSPENDED" }, where: { userId: held } });
    await tx.buyerProfile.update({ data: { hiddenAt: new Date(), hiddenReason: "x" }, where: { id: hidden.profileId } });
    const of = async (params: Record<string, string>) => (await names({ q: "Qz", ...params })).sort();
    expect(await of({ role: "admin" })).toEqual(["Qz Admin"]);
    expect(await of({ role: "seller" })).toEqual(["Qz Asking", "Qz Held"]);
    expect(await of({ state: "suspended" })).toEqual(["Qz Shut"]);
    expect(await of({ state: "closed" })).toEqual(["Qz Gone"]);
    expect(await of({ state: "waiting" })).toEqual(["Qz Asking"]);
    expect(await of({ state: "held" })).toEqual(["Qz Held"]);
    expect(await of({ role: "buyer", state: "hidden" })).toEqual(["Qz Hidden"]);
    expect(Object.fromEntries((await people(peopleQuery({ q: "Qz" }))).rows.map(({ person: { id }, state }) => [id, state?.label]))).toEqual({
      [admin]: undefined, [asking]: "Waiting for approval", [gone]: "Closed by them", [held]: "Seller access on hold", [hidden.userId]: "Profile hidden", [shut]: "Suspended",
    });
  }));

  it("marks admins who are only left from testing mode, once it is off", () => undone(async (tx) => {
    const [chosen, left] = [await person(tx, ["ADMIN"], "Qw Chosen"), await person(tx, ["ADMIN"], "Qw Left")];
    await audit(tx, { action: "testing_mode.access_granted", actorId: left, target: { id: left, type: "user" } });
    const states = async () => Object.fromEntries((await people(peopleQuery({ q: "Qw" }))).rows.map(({ person: { id }, state }) => [id, state?.label]));
    expect(await states()).toEqual({ [chosen]: undefined, [left]: "Admin from testing" });
    testingOn();
    expect(await states()).toEqual({ [chosen]: undefined, [left]: undefined });
  }));

  it("counts all and shows a page of them", () => undone(async (tx) => {
    for (let index = 0; index < PEOPLE_PER_PAGE + 2; index += 1) await person(tx, ["BUYER"], `Qy Person ${index}`);
    const [first, second, third] = await Promise.all(["1", "2", "3"].map((page) => people(peopleQuery({ page, q: "Qy" }))));
    expect([first, second, third].map(({ rows, total }) => [rows.length, total])).toEqual([[PEOPLE_PER_PAGE, PEOPLE_PER_PAGE + 2], [2, PEOPLE_PER_PAGE + 2], [0, PEOPLE_PER_PAGE + 2]]);
    expect(new Set([...first!.rows, ...second!.rows].map(({ person: { id } }) => id)).size).toBe(PEOPLE_PER_PAGE + 2);
  }));
});

it("names roles in a sentence", () => {
  expect([[], ["ADMIN"], ["SELLER", "BUYER"], ["ADMIN", "BUYER", "SELLER"]].map(rolesText)).toEqual(["No role yet", "Admin", "Buyer and seller", "Buyer, seller and admin"]);
});
