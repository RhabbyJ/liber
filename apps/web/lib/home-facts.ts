import type { HomeCondition, HomeFeature, HomeType } from "@liber/validators";

export type HomePhoto = {
  caption: string | null;
  height: number | null;
  id: string;
  /** A tiny picture (data: URL) shown while the photo loads. */
  placeholder: string | null;
  width: number | null;
  /** The widths it exists in. Empty for photos from before 2026-12: those have one size. */
  widths: number[];
};

/** A home as pages show it. Whoever gets one may see it: the server checks before it builds one. */
export type HomeFacts = {
  /** Street and unit, or null while it has no address. */
  address: string | null;
  /** Where exactly it is, as [longitude, latitude]. Null when the street map does not know the address. */
  at: [number, number] | null;
  baths: number | null;
  beds: number | null;
  city: string | null;
  condition: HomeCondition | null;
  description: string | null;
  features: HomeFeature[];
  hoaMonthly: number | null;
  id: string;
  /** As it was sent, because the seller took it back or it is another home now. Its photos are gone with it. */
  isPast?: true;
  /** Opened for invites while the team tests: nobody checked who owns it. Always labelled. */
  isTest: boolean;
  lotSize: number | null;
  /** The street address, or "Condo in Burbank". */
  name: string;
  parkingSpaces: number | null;
  photos: HomePhoto[];
  price: number | null;
  /** For the invited buyer: what it cost when the invite was sent, if that was another price. */
  priceAtInvite?: number;
  squareFeet: number | null;
  state: string | null;
  stories: number | null;
  type: HomeType;
  /** When the seller last changed something a buyer can see. Not known of a home as it was sent. */
  updatedAt?: string;
  yearBuilt: number | null;
  zip: string | null;
};
