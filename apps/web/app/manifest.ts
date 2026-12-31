import type { MetadataRoute } from "next";

/** What a phone or computer uses when somebody puts LiberDoor on the home screen: it then opens in a window of its own. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    background_color: "#ffffff",
    description: "Home buyers in Los Angeles County, and private invites to them.",
    display: "standalone",
    icons: [
      { sizes: "192x192", src: "/images/icons/icon-192.png", type: "image/png" },
      { sizes: "512x512", src: "/images/icons/icon-512.png", type: "image/png" },
      { purpose: "maskable", sizes: "512x512", src: "/images/icons/icon-512-maskable.png", type: "image/png" },
    ],
    id: "/",
    name: "LiberDoor",
    short_name: "LiberDoor",
    start_url: "/",
    theme_color: "#ffffff",
  };
}
