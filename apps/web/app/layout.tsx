import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { Early } from "../components/shell/early";
import { Shell } from "../components/shell/shell";
import { Clock } from "../components/ui/time";
import { noteEarly } from "../lib/early";
import { configuredSiteOrigin } from "../server/site-origin";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/ui.css";
import "./styles/shell.css";

const inter = localFont({
  display: "swap",
  src: "./fonts/inter-latin-opsz-normal.woff2",
  variable: "--font-inter",
  weight: "100 900",
});

export const viewport: Viewport = {
  themeColor: "#ffffff",
  viewportFit: "cover",
};

export const metadata: Metadata = {
  appleWebApp: { title: "LiberDoor" },
  // Prices and codes are not phone numbers.
  formatDetection: { address: false, date: false, email: false, telephone: false },
  metadataBase: new URL(configuredSiteOrigin() ?? "http://localhost:3000"),
  // How a shared link looks, with the picture in opengraph-image.jpg. Title and text come from the page.
  openGraph: { locale: "en_US", siteName: "LiberDoor", type: "website" },
  twitter: { card: "summary_large_image" },
  // Pages set their own title ("Log in" becomes "Log in · LiberDoor").
  title: {
    default: "LiberDoor: home buyers in Los Angeles County",
    template: "%s · LiberDoor",
  },
  description: "See who wants to buy a home like yours, and invite them to it privately.",
};

export default async function RootLayout({ children, overlay }: { children: ReactNode; overlay: ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html className={inter.variable} lang="en">
      <body>
        {/* Before anything can be pressed. Browsers hide the nonce from scripts, so React does not find it again. */}
        <script dangerouslySetInnerHTML={{ __html: `(${String(noteEarly)})()` }} nonce={nonce} suppressHydrationWarning />
        <a className="skip-link" href="#main-content">Skip to content</a>
        <Clock at={new Date().toISOString()}>
          <Shell>{children}</Shell>
          {overlay}
        </Clock>
        <Early />
      </body>
    </html>
  );
}
