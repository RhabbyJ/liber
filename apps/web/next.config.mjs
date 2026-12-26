import path from "node:path";
import { fileURLToPath } from "node:url";
import nextEnv from "@next/env";
import { contentSecurityPolicy } from "./config/content-security-policy.mjs";

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { loadEnvConfig } = nextEnv;
loadEnvConfig(workspaceRoot);
const isProduction = process.env.NODE_ENV === "production";

/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false, // Next.js would otherwise write its own AGENTS.md and CLAUDE.md files.
  devIndicators: false, // Next's badge would lie on the account menu, which stands in the same corner.
  // Its upgrade reminder stops the first `next dev` or `next build` an agent runs. `npm audit` in
  // `npm run check` and CI reports the same problems without failing an unrelated command.
  // `useOffline`: a link or a refresh waits for a lost connection. Without it the browser's own error page would take the
  // place of the page, also when a phone wakes up and is not connected yet.
  experimental: { agentUpgrade: false, useOffline: true },
  reactStrictMode: true,
  transpilePackages: ["@liber/db", "@liber/validators"],
  outputFileTracingIncludes: {
    "/api/loi/negotiations/*/pdf": ["./server/loi/fonts/DejaVuSans.ttf"],
  },
  // Here and not as pages: a page begins with its frame, and then it is too late to lead anywhere without scripts.
  async redirects() {
    const staff = {
      "audit-log": "/history", badges: "?show=documents", "buyer-profiles": "/people?role=buyer", documents: "?show=documents", homes: "?show=homes", invites: "",
      reports: "?show=reports", users: "/people",
    };
    return [
      // The names of the staff's pages before 2026-12. Emails and bookmarks still lead to them.
      ...Object.entries(staff).map(([before, now]) => ({ destination: `/admin${now}`, permanent: true, source: `/admin/${before}` })),
      ...["/buyer/notifications", "/seller/notifications"].map((source) => ({ destination: "/notifications", permanent: true, source })),
      { destination: "/account", permanent: true, source: "/profile" },
      // Where password managers send somebody who wants to change a password.
      { destination: "/account#login", permanent: false, source: "/.well-known/change-password" },
    ];
  },
  async headers() {
    const securityHeaders = [
      {
        key: "Content-Security-Policy",
        // Page requests replace this restrictive fallback with a fresh nonce in proxy.ts.
        value: contentSecurityPolicy({ nonce: null, production: isProduction, secure: false, supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL }),
      },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), payment=(), geolocation=(self)" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
    ];

    return [{ headers: securityHeaders, source: "/:path*" }];
  },
  turbopack: {
    root: workspaceRoot,
  },
};

export default nextConfig;
