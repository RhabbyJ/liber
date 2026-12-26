import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sentHome } from "../../../../server/admin/fixtures.test-helper";
import type { Tx } from "../../../../server/core/db";
import { as, buyer, person, seller, undone } from "../../../../server/test/database";
import { GET } from "./route";

const download = vi.hoisted(() => vi.fn());
vi.mock("../../../../server/supabase", () => ({
  // Only this one lets a large file take its time.
  createSupabaseAdminClient: ({ streams = false } = {}) => streams && ({ storage: { from: (bucket: string) => ({ download: (path: string) => ({ asStream: () => download(bucket, path) }) }) } }),
}));

beforeEach(() => { download.mockImplementation(async () => ({ data: new Blob(["%PDF-1.7 private"]).stream(), error: null })); });
afterEach(() => { vi.unstubAllEnvs(); download.mockReset(); });

const open = (documentId: string) => GET(new NextRequest(`http://localhost:3004/api/documents/${documentId}`), { params: Promise.resolve({ documentId }) });

async function sent(tx: Tx, facts: { mimeType?: string; reviewStatus?: "PENDING" | "WITHDRAWN" } = {}) {
  const { profileId, userId } = await buyer(tx);
  const { id } = await tx.verificationDocument.create({
    data: { buyerProfileId: profileId, documentType: "PRE_APPROVAL", mimeType: "application/pdf", originalFilename: "Maya\"\r\nX: 1.pdf", storagePath: `${userId}/letter.pdf`, uploadedByUserId: userId, userId, ...facts },
    select: { id: true },
  });
  return { documentId: id, ownerId: userId };
}
const openings = (tx: Tx, documentId: string) => tx.adminAuditLog.findMany({ select: { action: true, actorUserId: true, metadata: true }, where: { targetId: documentId } });

describe("opening a private document", () => {
  it("shows it to its owner, as what it is, and nowhere else", () => undone(async (tx) => {
    const { documentId, ownerId } = await sent(tx);
    const answer = await as(ownerId, () => open(documentId));
    expect(answer.status).toBe(200);
    expect(await answer.text()).toBe("%PDF-1.7 private");
    expect(Object.fromEntries(answer.headers)).toMatchObject({
      "cache-control": "private, no-store", "content-disposition": 'inline; filename="pre-approval.pdf"', "content-type": "application/pdf", "x-content-type-options": "nosniff",
    });
    expect(download).toHaveBeenCalledWith("verification-documents", `${ownerId}/letter.pdf`);
    expect(await openings(tx, documentId)).toEqual([]);
  }));

  it("writes down which admin opened it", () => undone(async (tx) => {
    const { documentId } = await sent(tx);
    const adminId = await person(tx, ["ADMIN"]);
    expect((await as(adminId, () => open(documentId))).status).toBe(200);
    expect(await openings(tx, documentId)).toMatchObject([{ action: "document.opened", actorUserId: adminId }]);
    // A paper about a home also says for which address it was, because the seller can change that later.
    const { idPaper } = await sentHome(tx, await seller(tx), { addressLine1: "12 Oak Street" });
    expect((await as(adminId, () => open(idPaper))).status).toBe(200);
    expect(await openings(tx, idPaper)).toEqual([{ action: "document.opened", actorUserId: adminId, metadata: { address: "12 Oak Street" } }]);
  }));

  it("gives a stranger the same answer as for a document that does not exist", () => undone(async (tx) => {
    const { documentId } = await sent(tx);
    const strangerId = await person(tx, ["BUYER", "SELLER"]);
    const answers = await as(strangerId, () => Promise.all([open(documentId), open("nothing"), open("not an id!")]));
    expect(answers.map(({ status }) => status)).toEqual([404, 404, 404]);
    expect(new Set(await Promise.all(answers.map((answer) => answer.text()))).size).toBe(1);
    expect((await open(documentId)).status).toBe(401);
    expect(download).not.toHaveBeenCalled();
  }));

  it("keeps what its owner took back from admins", () => undone(async (tx) => {
    const { documentId, ownerId } = await sent(tx, { reviewStatus: "WITHDRAWN" });
    const adminId = await person(tx, ["ADMIN"]);
    expect((await as(adminId, () => open(documentId))).status).toBe(404);
    expect((await as(ownerId, () => open(documentId))).status).toBe(200);
  }));

  it("lets a browser show nothing but PDFs and pictures", () => undone(async (tx) => {
    const { documentId, ownerId } = await sent(tx, { mimeType: "text/html" });
    const answer = await as(ownerId, () => open(documentId));
    expect(answer.headers.get("content-type")).toBe("application/octet-stream");
    expect(answer.headers.get("content-disposition")).toMatch(/^attachment;/);
  }));

  it("says so when the file is gone or cannot be reached", () => undone(async (tx) => {
    const { documentId, ownerId } = await sent(tx);
    download.mockResolvedValueOnce({ data: null, error: { status: 400, statusCode: "404" } });
    expect((await as(ownerId, () => open(documentId))).status).toBe(404);
    download.mockResolvedValueOnce({ data: null, error: { status: 500 } });
    expect((await as(ownerId, () => open(documentId))).status).toBe(503);
  }));

  it("opens nothing where documents are not scanned for malware yet", () => undone(async (tx) => {
    const { documentId, ownerId } = await sent(tx);
    vi.stubEnv("VERCEL_ENV", "production");
    expect((await as(ownerId, () => open(documentId))).status).toBe(503);
    expect(download).not.toHaveBeenCalled();
  }));
});
