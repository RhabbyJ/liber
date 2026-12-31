"use server";

import {
  archivedHome, homeArchive, homeDescription, homeDetails, homeOwnership, homePaper, homePhotos, homePrice, homeTarget, newAddress, newHome, photoCaption,
} from "@liber/validators";
import { refresh } from "next/cache";
import { homeHref } from "../../lib/property-steps";
import { safeInternalPath } from "../../lib/redirect";
import { action } from "../core/action";
import { reviewTime } from "../verification/review-time";
import * as add from "./add";
import * as change from "./change";
import * as ownership from "./ownership";
import * as photos from "./photos";

const role = "SELLER";
const HOUR = 3_600;
const VERIFIED = "Your home is verified";
/** Adding a home can cost two lookups. */
const adding = { max: 30, name: "home-add", per: 24 * HOUR };
const writing = { max: 200, name: "home-write", per: HOUR };
/** Sorting fifty photos by hand takes many steps. */
const sorting = { max: 900, name: "home-photos", per: HOUR };

export const addHome = action({ input: newHome, limit: adding, name: "home.add", role }, async ({ input: { next, ...home }, user }) => {
  const { homeId, known } = await add.addHome(user, home);
  const back = safeInternalPath(next, "");
  return {
    // A new one needs no words: its page opens, with the address as its title.
    ...(known && { message: known === "archived" ? "You have this home already, in your archive" : "You have this home already" }),
    next: `/seller/properties/${homeId}/edit${back ? `?next=${encodeURIComponent(back)}` : ""}`,
  };
});

export const saveDetails = action({ input: homeDetails, limit: writing, name: "home.details", role }, async ({ input, user }) => {
  await change.saveDetails(user, input);
  refresh();
  return { message: "Details saved" };
});

export const savePrice = action({ input: homePrice, limit: writing, name: "home.price", role }, async ({ input: { price, ...home }, user }) => {
  await change.savePrice(user, home, price);
  refresh();
  return { message: price === null ? "Price removed" : "Price saved" };
});

export const saveDescription = action({ input: homeDescription, limit: writing, name: "home.description", role }, async ({ input: { description, was, ...home }, user }) => {
  await change.saveDescription(user, home, { description, was });
  refresh();
  return { message: description === null ? "Description removed" : "Description saved" };
});

/** Answers with what would end when there is something: nothing has happened then. */
export const changeAddress = action<typeof newAddress, change.Changed>({ input: newAddress, limit: writing, name: "home.address", role }, async ({ input, user }) => {
  const data = await change.changeAddress(user, input);
  if (data.ask) return { data };
  refresh();
  return { data, message: data.review ? "Address saved. Send your home for review again." : "Address saved" };
});

export const archiveHome = action<typeof homeArchive, change.Changed>({ input: homeArchive, limit: writing, name: "home.archive", role }, async ({ input, user }) => {
  const data = await change.archiveHome(user, input);
  if (!data.ask) refresh();
  return { data };
});

export const returnHome = action({ input: archivedHome, limit: writing, name: "home.return", role }, async ({ input, user }) => {
  const { again } = await change.returnHome(user, input);
  refresh();
  return { message: again ? "Home is back on your list. It has to be verified again." : "Home is back on your list" };
});

export const deleteHome = action({ input: archivedHome, limit: writing, name: "home.delete", role }, async ({ input, user }) => {
  await change.deleteHome(user, input);
  refresh();
  return { message: "Home deleted" };
});

export const orderPhotos = action({ input: homePhotos, limit: sorting, name: "home.photo-order", role }, async ({ input, user }) => {
  await photos.orderPhotos(user, input);
  refresh();
});

export const captionPhoto = action({ input: photoCaption, limit: sorting, name: "home.photo-caption", role }, async ({ input, user }) => {
  await photos.captionPhoto(user, input);
  refresh();
});

export const deletePhotos = action({ input: homePhotos, limit: sorting, name: "home.photo-delete", role }, async ({ input, user }) => {
  await photos.deletePhotos(user, input);
  refresh();
});

export const returnPhotos = action({ input: homePhotos, limit: sorting, name: "home.photo-return", role }, async ({ input, user }) => {
  await photos.returnPhotos(user, input);
  refresh();
});

export const reusePhotoId = action({ input: homeTarget, limit: writing, name: "home.reuse-id", role }, async ({ input, user }) => {
  await ownership.reusePhotoId(user, input);
  refresh();
});

export const removePaper = action({ input: homePaper, limit: writing, name: "home.paper-remove", role }, async ({ input, user }) => {
  await ownership.removePaper(user, input);
  refresh();
});

export const sendForReview = action({ input: homeOwnership, limit: writing, name: "home.review", role }, async ({ input, user }) => {
  const isVerified = await ownership.sendForReview(user, input);
  refresh();
  if (isVerified) return { message: VERIFIED };
  const time = await reviewTime("HOME").catch(() => null);
  return { message: time ? `Sent for review. ${time}` : "Sent for review" };
});

/** Every try can cost a lookup in public records. */
export const verifyOwnHome = action({ input: homeOwnership, limit: { max: 20, name: "home-verify", per: 24 * HOUR }, name: "home.verify", role }, async ({ input, user }) => {
  const now = await ownership.verifyOwnHome(user, input);
  if (now === "ID") return { next: `/account/identity?next=${encodeURIComponent(`${homeHref(input.homeId)}#ownership`)}` };
  refresh();
  return { message: now === "VERIFIED" ? VERIFIED : "Now add one paper" };
});

export const testOwnHome = action({ input: homeTarget, limit: writing, name: "home.test-own", role: "ADMIN" }, async ({ input, user }) => {
  await ownership.testOwnHome(user, input);
  refresh();
  return { message: "Open for testing" };
});
