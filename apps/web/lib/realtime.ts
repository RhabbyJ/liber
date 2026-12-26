import type { LiveHint } from "./live";

type Status = "connected" | "lost";

/**
 * The person's own private topic: the database sends a hint there when something of theirs changes.
 * One connection per tab, loaded after the page. The session cookie stays out of reach of scripts, so the
 * short-lived access token comes from our own route. Returns how to close it.
 * What was sent since `since` (milliseconds) comes first, so nothing is lost between reading a page and listening.
 */
export function connectRealtime({ onHint, onStatus, since, userId }: {
  onHint: (hint: LiveHint) => void;
  onStatus: (status: Status) => void;
  since: number;
  userId: string;
}) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return () => {};
  let closed = false;
  let close = () => {};

  void (async () => {
    const { RealtimeClient } = await import("@supabase/realtime-js");
    if (closed) return;
    const client = new RealtimeClient(`${url.replace(/^http/, "ws")}/realtime/v1`, {
      accessToken: accessTokenSource(),
      params: { apikey: key },
    });
    close = () => { void client.disconnect(); };
    await client.setAuth();
    if (closed) return close();
    client.channel(`user:${userId}`, { config: { broadcast: { replay: { limit: 25, since } }, private: true } })
      .on("broadcast", { event: "hint" }, ({ payload }) => {
        if (closed) return;
        const { conversationId, kind, seq } = (payload ?? {}) as Record<string, unknown>;
        onHint({
          ...(typeof conversationId === "string" ? { conversationId } : {}),
          kind: typeof kind === "string" ? kind : "changed",
          ...(typeof seq === "number" ? { seq } : {}),
        });
      })
      .subscribe((status) => {
        if (!closed) onStatus(status === "SUBSCRIBED" ? "connected" : "lost");
      });
  })().catch(() => { if (!closed) onStatus("lost"); });

  return () => {
    closed = true;
    close();
  };
}

/** The client asks at every heartbeat; the route is only called when the last token is nearly over. */
function accessTokenSource() {
  let current: { expiresAt: number; token: string } | null = null;
  return async () => {
    if (current && current.expiresAt - Date.now() > 60_000) return current.token;
    const response = await fetch("/api/realtime-token", { cache: "no-store", credentials: "same-origin" });
    if (!response.ok) throw new Error("No realtime token.");
    const { expiresAt, token } = await response.json() as { expiresAt: number; token: string };
    current = { expiresAt, token };
    return token;
  };
}
