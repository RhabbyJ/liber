import type { MetadataRoute } from "next";
import { checkPrice } from "../server/identity/price";
import { configuredSiteOrigin } from "../server/site-origin";
import { testingMode } from "../server/testing-mode";

/** The pages for guests. Nothing about a person or a home is ever listed. */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = configuredSiteOrigin();
  if (!origin || testingMode()) return [];
  return ["/", "/how-it-works", ...checkPrice() ? ["/pricing"] : [], "/signup", "/login", "/terms", "/privacy"].map((path) => ({ url: `${origin}${path}` }));
}
