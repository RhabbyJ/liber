import type { MetadataRoute } from "next";
import { PRIVATE_PAGES } from "../lib/private-page";
import { configuredSiteOrigin } from "../server/site-origin";
import { testingMode } from "../server/testing-mode";

/** Only the pages for guests may be crawled. Everything about a person or a home is private and also sends noindex. */
export default function robots(): MetadataRoute.Robots {
  // While the team tests, every account becomes an admin: keep crawlers out.
  if (testingMode()) return { rules: { disallow: "/", userAgent: "*" } };
  const origin = configuredSiteOrigin();
  return {
    rules: {
      allow: ["/", "/how-it-works", "/login", "/pricing", "/privacy", "/signup", "/terms"],
      disallow: [...PRIVATE_PAGES, "/api", "/auth"],
      userAgent: "*",
    },
    ...(origin ? { sitemap: `${origin}/sitemap.xml` } : {}),
  };
}
