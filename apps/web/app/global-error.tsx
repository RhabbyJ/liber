"use client";

import type { CSSProperties } from "react";
import { explain, useAnotherTry } from "../components/guest/failure";
import { WORDMARK_BOX, WORDMARK_DOORS, WORDMARK_LETTERS } from "../lib/brand";

// Takes the place of the whole document when the frame around all pages fails. No stylesheet, font or navigation is
// left then, so everything it needs is in here, in the colors of app/styles/tokens.css.
const ink = "#111116";
const green = "#5bb43f";
const brand = "#103d29";
const styles = {
  body: { background: "#f6f6f8", color: ink, font: '16px/24px Inter, system-ui, "Segoe UI", Roboto, sans-serif', margin: 0 },
  brand: { alignItems: "center", color: ink, display: "inline-flex", minHeight: 44 },
  button: { background: brand, border: 0, borderRadius: 12, color: "#fff", cursor: "pointer", font: "inherit", fontWeight: 700, marginTop: 24, minHeight: 44, padding: "10px 20px" },
  header: { background: "#fff", borderBottom: "1px solid #dfdfe5", display: "flex", padding: "9px clamp(16px, 2.3vw, 32px) 10px" },
  link: { color: ink, fontWeight: 600, textDecorationColor: green, textDecorationLine: "underline", textDecorationThickness: 2, textUnderlineOffset: 4 },
  main: { boxSizing: "border-box", margin: "0 auto", maxWidth: 688, padding: "min(24vh, 240px) 24px 64px", textAlign: "center" },
  mark: { display: "block", height: 25 },
  meta: { color: "#696974", fontSize: 14, margin: "8px 0 0" },
  text: { color: "#4f4f59", margin: 0 },
  title: { fontSize: "clamp(24px, 4vw, 32px)", fontWeight: 800, letterSpacing: "-0.025em", lineHeight: 1.25, margin: "0 0 12px", textWrap: "balance" },
} satisfies Record<string, CSSProperties>;

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const { again, isOnline, isTrying } = useAnotherTry(error, retry);
  const { reference, text, title, unexpected } = explain(error, isOnline);
  // Plain links load a new document, which is what somebody needs whose document is broken.
  return (
    <html lang="en">
      <body style={styles.body}>
        <title>{`${title} · LiberDoor`}</title>
        <meta content="width=device-width, initial-scale=1" name="viewport" />
        <header style={styles.header}>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a aria-label="LiberDoor, back to the map" href="/" style={styles.brand}>
            <svg aria-hidden="true" style={styles.mark} viewBox={`${WORDMARK_BOX.x} ${WORDMARK_BOX.y} ${WORDMARK_BOX.width} ${WORDMARK_BOX.height}`}>
              <path d={WORDMARK_LETTERS} fill="currentColor" />
              <path d={WORDMARK_DOORS} fill={green} />
            </svg>
          </a>
        </header>
        <main role="alert" style={styles.main}>
          <h1 style={styles.title}>{title}</h1>
          <p style={styles.text}>{text}</p>
          {unexpected ? (
            // eslint-disable-next-line @next/next/no-html-link-for-pages
            <p style={styles.meta}>If it happens again, <a href="/how-it-works#help" style={styles.link}>write to us</a>{reference ? ` and mention ${reference}` : null}.</p>
          ) : null}
          <button aria-disabled={isTrying || undefined} onClick={again} style={styles.button} type="button">{isTrying ? "Trying again…" : "Try again"}</button>
        </main>
      </body>
    </html>
  );
}
