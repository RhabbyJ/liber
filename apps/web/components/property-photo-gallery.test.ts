import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import * as format from "../lib/format";
import * as inviteStatus from "../lib/invite-status";
import * as notificationFormat from "../lib/notification-format";
import * as photoViewer from "../lib/photo-viewer";
import type { InviteView } from "../lib/invite-status";

const nativeRequire = createRequire(import.meta.url);

function compile<T>(file: string, mocks: Record<string, unknown>): T {
  const moduleExports = {} as T;
  const compiled = ts.transpileModule(readFileSync(path.resolve(file), "utf8"), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("require", "exports", compiled)((id: string) => mocks[id] ?? nativeRequire(id), moduleExports);
  return moduleExports;
}

const icon = { Icon: ({ name }: { name: string }) => createElement("span", { "data-icon": name }) };
const link = ({ children, href, ...rest }: { children: ReactNode; href: string }) => createElement("a", { href, ...rest }, children);

const { PropertyPhotoGallery } = compile<typeof import("./property-photo-gallery")>("components/property-photo-gallery.tsx", {
  "../lib/photo-viewer": photoViewer,
  "./icon": icon,
  "./private-property-photo": { PrivatePropertyPhoto: ({ imageId }: { imageId: string }) => createElement("span", { "data-photo": imageId }) },
  "./property-type-artwork": { PropertyTypeArtwork: () => createElement("span", { className: "artwork" }) },
  "./property-photo-gallery.css": {},
});

const { BuyerInviteCard } = compile<typeof import("./buyer-invite-card")>("components/buyer-invite-card.tsx", {
  "next/link": { __esModule: true, default: link },
  "../lib/format": format,
  "../lib/invite-status": inviteStatus,
  "../lib/notification-format": notificationFormat,
  "./buyer-invite-responses": { BuyerInviteResponses: () => createElement("div", { className: "responses" }) },
  "./icon": icon,
  "./property-cover-photo": { PropertyCoverPhoto: ({ imageId }: { imageId?: string }) => createElement("span", { "data-cover": imageId ?? "sample" }) },
});

const photos = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `photo-${index + 1}` }));
const gallery = (props: Partial<Parameters<typeof PropertyPhotoGallery>[0]>) => renderToStaticMarkup(createElement(PropertyPhotoGallery, {
  photos: [], propertyType: "HOME", seed: "property-1", title: "12 Elm St", ...props,
}));

describe("property photo gallery", () => {
  it("shows the cover and four tiles, each opening the viewer, with a see-all button", () => {
    const html = gallery({ photos: photos(7) });
    expect(html).toContain('class="property-gallery mosaic" data-count="5"');
    expect(html.match(/class="property-gallery-tile"/g)).toHaveLength(5);
    expect(html).toContain('aria-label="Open photo 1 of 7"');
    expect(html).toContain('aria-label="Open photo 5 of 7"');
    expect(html).not.toContain("photo-6");
    expect(html).toContain('<span data-icon="grid"></span>See all 7 photos');
    expect(html).toContain("1 / 7");
    expect(html).not.toContain("<dialog");
  });

  it("lays out a single photo without the see-all button", () => {
    const html = gallery({ photos: photos(1) });
    expect(html).toContain('data-count="1"');
    expect(html).not.toContain("See all");
  });

  it("labels the sample artwork when the seller shared no photos, and the grid shows nothing", () => {
    const html = gallery({ photos: [] });
    expect(html).toContain('class="property-gallery mosaic is-empty"');
    expect(html).toContain("Sample photo · the seller has not shared photos yet");
    expect(html).not.toContain("<button");
    expect(gallery({ layout: "grid", photos: [] })).toBe("");
  });

  it("shows every photo as a thumbnail in the grid layout", () => {
    const html = gallery({ layout: "grid", photos: photos(7) });
    expect(html.match(/class="property-gallery-tile"/g)).toHaveLength(7);
    expect(html).not.toContain("See all");
  });
});

const invite = (overrides: Partial<InviteView> = {}): InviteView => ({
  buyer: "Jules P.", buyerProfileId: "profile-1", conversationAvailable: true, conversationId: "conversation-1",
  expiresAt: "2099-01-01T00:00:00.000Z", id: "invite-1", imageIds: ["photo-1", "photo-2", "photo-3"], message: "Have a look.",
  property: "12 Elm St", propertyId: "property-1", propertyPrice: 1_250_000, propertyStatus: "Ownership verified", propertyType: "HOME",
  sentAt: "2026-11-01T10:00:00.000Z", sentAtDate: "2026-11-01", status: "Sent", title: "Property invite", ...overrides,
});
const card = (value: InviteView) => renderToStaticMarkup(createElement(BuyerInviteCard, { action: async (state) => state, actionId: "action-1", invite: value }));

describe("buyer invite card", () => {
  it("opens the property page from the photo and an explicit details link", () => {
    const html = card(invite());
    expect(html).toContain('<a href="/buyer/invites/invite-1" aria-hidden="true" class="buyer-invite-media" tabindex="-1"><span data-cover="photo-1"></span>');
    expect(html).toContain('<span class="buyer-invite-view-tag"><span data-icon="grid"></span>3 photos</span>');
    expect(html).toContain('<a href="/buyer/invites/invite-1" class="buyer-invite-details-link">View property details and all 3 photos<span data-icon="chevron-right"></span></a>');
    expect(html).toContain('<div class="responses"></div>');
  });

  it("offers details without a photo count when there is one photo or none", () => {
    const html = card(invite({ imageIds: [] }));
    expect(html).toContain('<span data-cover="sample"></span>');
    expect(html).toContain('<span data-icon="expand"></span>View details');
    expect(html).toContain(">View property details<span");
  });

  it("does not link closed invites, which no longer grant access to the property", () => {
    for (const status of ["Declined", "Expired", "Withdrawn"] as const) {
      const html = card(invite({ status }));
      expect(html).not.toContain("/buyer/invites/");
      expect(html).toContain('<div class="buyer-invite-media">');
    }
  });
});
