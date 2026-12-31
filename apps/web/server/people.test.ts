import { describe, expect, it } from "vitest";
import { publicPerson } from "./people";

const account = (email: string, name: string | null, id = "11111111-1111-4111-8111-111111111111") => ({ avatarVariant: "avatarka:animals:3", email, id, name });

describe("a person as others see them", () => {
  it("is a first name and an initial, and never an address or an account id", () => {
    const maya = publicPerson(account("maya@liber.test", "Maya Rivera"));
    expect(maya).toEqual({ code: expect.stringMatching(/^[0-9A-F]{12}$/), color: expect.any(Number), name: "Maya R." });
    expect(JSON.stringify(maya)).not.toMatch(/liber\.test|Rivera|1111/);
    expect(publicPerson(account("maya@liber.test", null)).name).toBe("Member");
  });

  it("has a code that survives another name and tells two people of the same name apart", () => {
    const { code } = publicPerson(account("maya@liber.test", "Maya Rivera"));
    expect(publicPerson(account("new@liber.test", "Maya Cruz")).code).toBe(code);
    expect(publicPerson(account("maya@liber.test", "Maya Rivera", "22222222-2222-4222-8222-222222222222")).code).not.toBe(code);
  });

  it("says that a demo account is one, whatever it is called", () => {
    for (const email of ["liber-demo-buyer-alpha-20260711@example.com", "someone@EXAMPLE.org"]) expect(publicPerson(account(email, "LiberDoor Demo Buyer Alpha")).name).toBe("Demo account");
    for (const email of ["maya@myexample.com", "maya@example.com.au", "example.com@liber.test"]) expect(publicPerson(account(email, "Maya Rivera")).name).toBe("Maya R.");
  });
});
