import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (file: string) => readFile(path.resolve(`server/domain/${file}`), "utf8");

describe("invite-list moderation projection", () => {
  it("projects the canonical invite-message redaction into every invite list", async () => {
    const [projection, invites, moderation] = await Promise.all([
      read("invite-projection.ts"),
      read("invites.ts"),
      read("admin-moderation.ts"),
    ]);
    const mapper = between(projection, "export function inviteFromDb", "export async function labelSyntheticInvites");
    const selector = between(projection, "export const inviteModerationMessages", "\n};");
    // Both buyer reads (the list and one invite's property page) share one include.
    const buyerInclude = between(invites, "const buyerInviteInclude", "satisfies Prisma.InviteInclude");
    const buyerList = between(invites, "export async function listBuyerInvites", "export async function getBuyerInviteProperty");
    const buyerProperty = between(invites, "export async function getBuyerInviteProperty", "export async function respondToInvite");
    expect(buyerInclude).toContain("messages: inviteModerationMessages");
    expect(buyerList).toContain("include: buyerInviteInclude");
    expect(buyerList).toContain("invites.map(inviteFromDb)");
    expect(buyerProperty).toContain("...buyerInviteInclude");
    expect(buyerProperty).not.toContain("conversation:");
    expect(buyerProperty).toContain("inviteFromDb(invite)");
    const listQueries = [
      between(invites, "export async function listSellerInvites"),
      between(moderation, "export async function listAdminInvites"),
    ];

    expect(selector).toContain('where: { kind: "INVITE" as const }');
    expect(selector).toContain("select: { moderationStatus: true }");
    for (const listQuery of listQueries) {
      expect(listQuery).toContain("messages: inviteModerationMessages");
      expect(listQuery).toContain("invites.map(inviteFromDb)");
    }

    expect(mapper).toContain('message.moderationStatus === "REDACTED"');
    expect(mapper).toContain("visibleMessageBody(");
    expect(mapper).toContain('"REDACTED"');
    expect(mapper).toContain("message: displayMessage");
    expect(projection).toContain('import { visibleMessageBody } from "../messaging/content"');
  });

  it("keeps the newly sent invite response on the unredacted fallback", async () => {
    const sendInvite = between(await read("invite-send.ts"), "export async function sendInvite");

    expect(sendInvite).toContain(
      "inviteFromDb({ ...result.created, conversation: { id: result.conversationId } })",
    );
    expect(sendInvite).not.toContain("messages: inviteModerationMessages");
  });
});

/** The source from `start` up to `end`, or to the end of the module when `end` is omitted. */
function between(source: string, start: string, end?: string) {
  const startIndex = source.indexOf(start);
  expect(startIndex).toBeGreaterThanOrEqual(0);
  if (end === undefined) return source.slice(startIndex);
  const endIndex = source.indexOf(end, startIndex);
  expect(endIndex).toBeGreaterThan(startIndex);
  return source.slice(startIndex, endIndex);
}
