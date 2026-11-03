import { describe, expect, it } from "vitest";
import { buyerInvitePropertyHref } from "./invite-status";
import { photoLabel, stepPhotoIndex, swipeStep } from "./photo-viewer";

describe("photo viewer navigation", () => {
  it("wraps forward and backward through the photo set", () => {
    expect(stepPhotoIndex(0, 5, 1)).toBe(1);
    expect(stepPhotoIndex(4, 5, 1)).toBe(0);
    expect(stepPhotoIndex(0, 5, -1)).toBe(4);
    expect(stepPhotoIndex(2, 5, -7)).toBe(0);
    expect(stepPhotoIndex(0, 1, 1)).toBe(0);
    expect(stepPhotoIndex(3, 0, 1)).toBe(0);
  });

  it("turns a deliberate horizontal swipe into a step and ignores small drags", () => {
    expect(swipeStep(-80)).toBe(1);
    expect(swipeStep(80)).toBe(-1);
    expect(swipeStep(-39)).toBe(0);
    expect(swipeStep(12)).toBe(0);
  });

  it("names each photo by the seller's description or its position", () => {
    expect(photoLabel("12 Elm St", 2, 8)).toBe("12 Elm St, photo 3 of 8");
    expect(photoLabel("12 Elm St", 0, 8, "  Kitchen with island  ")).toBe("Kitchen with island");
    expect(photoLabel("12 Elm St", 0, 8, "   ")).toBe("12 Elm St, photo 1 of 8");
  });
});

describe("buyer invite property links", () => {
  it("links only open invites to the property page", () => {
    for (const status of ["Sent", "Viewed", "Accepted"]) {
      expect(buyerInvitePropertyHref({ id: "invite 1", status })).toBe("/buyer/invites/invite%201");
    }
    for (const status of ["Declined", "Expired", "Withdrawn", "Unavailable", "Invite"]) {
      expect(buyerInvitePropertyHref({ id: "invite-1", status })).toBeNull();
    }
  });
});
