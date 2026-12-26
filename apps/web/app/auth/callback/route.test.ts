import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ enterByReturnedCode: vi.fn(), flash: vi.fn(), reportError: vi.fn() }));
vi.mock("../../../server/account/links", async (original) => ({ ...await original<object>(), enterByReturnedCode: mocks.enterByReturnedCode }));
vi.mock("../../../server/core/flash", () => ({ flash: mocks.flash }));
vi.mock("../../../server/core/report", () => ({ reportError: mocks.reportError }));
import { AppError } from "../../../server/core/errors";
import { GET } from "./route";

/** Where a link leads. next/navigation says so by throwing. */
async function leads(search: string) {
  const error = await GET(new NextRequest(`https://liber.test/auth/callback${search}`)).then(() => null, (thrown: { digest?: string }) => thrown);
  return error?.digest?.split(";")[2];
}

describe("coming back from a mail", () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it("goes where the account says, and never where the address says", async () => {
    mocks.enterByReturnedCode.mockResolvedValue("/buyer/profile");
    for (const more of ["", "&next=https://attacker.test", "&next=//attacker.test", "&redirect_to=/admin", "&next=/admin"]) expect(await leads(`?code=abc${more}`)).toBe("/buyer/profile");
    expect(mocks.enterByReturnedCode).toHaveBeenCalledWith("abc");
  });

  it("explains a link that does not work any more", async () => {
    mocks.enterByReturnedCode.mockResolvedValue(null);
    for (const search of ["", "?code=used", "?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid"]) expect(await leads(search)).toBe("/auth/confirm");
    expect(mocks.flash).not.toHaveBeenCalled();
  });

  it("says what is wrong when it is not the link, and reports only what nobody expected", async () => {
    mocks.enterByReturnedCode.mockRejectedValue(new AppError("SUSPENDED", "This account is suspended. Reason: Asked buyers for money."));
    expect(await leads("?code=abc")).toBe("/login");
    expect(mocks.flash).toHaveBeenLastCalledWith("This account is suspended. Reason: Asked buyers for money.");
    expect(mocks.reportError).not.toHaveBeenCalled();
    mocks.enterByReturnedCode.mockRejectedValue(new Error("a mistake of ours"));
    expect(await leads("?code=abc")).toBe("/login");
    expect(mocks.flash).toHaveBeenLastCalledWith("Something went wrong on our side. Nothing was changed. Try again.");
    expect(mocks.reportError).toHaveBeenCalledOnce();
  });

  it("asks before it uses a token up, because mail programs open links too", async () => {
    expect(await leads("?token_hash=pkce_abc&type=recovery&next=https://attacker.test")).toBe("/auth/confirm?token_hash=pkce_abc&type=recovery");
    expect(mocks.enterByReturnedCode).not.toHaveBeenCalled();
  });

  it("knows Supabase's message that the other mailbox is still missing", async () => {
    expect(await leads("?message=Confirmation+link+accepted.+Please+proceed+to+confirm+link+sent+to+the+other+email")).toBe("/auth/confirm?left=1");
  });
});
