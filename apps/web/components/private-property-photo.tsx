"use client";

import { useEffect, useState } from "react";
import { Icon } from "./icon";

// The image route signs URLs for 60 seconds; reuse one only while it is clearly still valid.
const FRESH_MS = 45_000;
const signedUrls = new Map<string, { url: string; at: number }>();

function freshUrl(imageId: string) {
  const cached = signedUrls.get(imageId);
  return cached && Date.now() - cached.at < FRESH_MS ? cached.url : null;
}

async function fetchSignedUrl(imageId: string, signal: AbortSignal) {
  try {
    const response = await fetch(`/api/property-images/${encodeURIComponent(imageId)}`, { cache: "no-store", signal });
    if (!response.ok) return null;
    const data = await response.json() as { signedUrl?: string };
    if (!data.signedUrl) return null;
    signedUrls.set(imageId, { url: data.signedUrl, at: Date.now() });
    return data.signedUrl;
  } catch {
    return null;
  }
}

/**
 * One private property photo, read through the authorized image route. Callers key it by
 * image id. A load error (usually an expired URL) asks for a fresh URL once before giving up.
 */
export function PrivatePropertyPhoto({ alt, className, imageId }: { alt: string; className?: string; imageId: string }) {
  const [cachedUrl] = useState(() => freshUrl(imageId));
  const [url, setUrl] = useState(cachedUrl);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (attempt === 0 && cachedUrl) return;
    const controller = new AbortController();
    void fetchSignedUrl(imageId, controller.signal).then((next) => {
      if (controller.signal.aborted) return;
      if (next) setUrl(next);
      else setFailed(true);
    });
    return () => controller.abort();
  }, [attempt, cachedUrl, imageId]);

  function retry() {
    if (attempt > 0) {
      setFailed(true);
      return;
    }
    signedUrls.delete(imageId);
    setAttempt(1);
  }

  return (
    <span className={`private-property-photo${loaded ? " loaded" : ""}${failed ? " failed" : ""}${className ? ` ${className}` : ""}`}>
      {failed ? <Icon name="home" size={32} /> : url ? (
        // Signed URLs stay browser-direct and expire quickly; next/image would cache them.
        // eslint-disable-next-line @next/next/no-img-element
        <img alt={alt} draggable={false} onError={retry} onLoad={() => setLoaded(true)} src={url} />
      ) : null}
    </span>
  );
}
