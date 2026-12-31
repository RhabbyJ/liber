import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

const HALF_WRITTEN = /module factory is not available|"message":"\.\/(apps|packages)\//;

/**
 * One request to a site, as a program would send it: no browser, no redirects followed. Fails unless the status is the
 * expected one (or one of them). `who` is somebody with `cookies`, or null for a stranger; `origin` is the site the request
 * claims to come from, null for none.
 */
export async function sendRequest(site, who, address, { body, expect = 200, form, headers: more, method = body || form ? "POST" : "GET", origin = site } = {}) {
  const headers = { ...more, Cookie: (who?.cookies ?? []).map((cookie) => `${cookie.name}=${cookie.value}`).join("; ") };
  if (method !== "GET" && origin) headers.Origin = origin;
  if (body) headers["Content-Type"] = "application/json";
  const send = () => fetch(new URL(address, site), { body: body ? JSON.stringify(body) : form, headers, method, redirect: "manual" });
  let response = await send();
  let bytes = Buffer.from(await response.arrayBuffer());
  let text = bytes.toString();
  // The development server answers everything with an error while a file is half written, sometimes in the middle of a page
  // that began well. Reading again is safe, and so is sending again what was answered with 500: nothing has run then.
  for (let tries = 0; (response.status === 500 || method === "GET") && HALF_WRITTEN.test(text) && tries < 15; tries += 1) {
    await sleep(2500);
    response = await send();
    bytes = Buffer.from(await response.arrayBuffer());
    text = bytes.toString();
  }
  // Pages are streamed: a refused or broken one still answers 200 and says so in its markup, in the place of the part that
  // ended early, or in a script when that place was already sent. Parts left to the browser on purpose are fine.
  const ended = [...text.matchAll(/(?:data-dgst="|\$RX\("[^"]*",")([^"]*)"/g)].map(([, how]) => how).find((how) => how !== "BAILOUT_TO_CLIENT_SIDE_RENDERING");
  const status = !ended ? response.status : ended.startsWith("NEXT_REDIRECT") ? 307 : ended.endsWith(";404") ? 404 : 500;
  assert([expect].flat().includes(status), `${method} ${address} answered ${status} instead of ${expect}. ${text.startsWith("{") ? text.slice(0, 300) : ""}`);
  const json = response.headers.get("content-type")?.includes("application/json") ? JSON.parse(text) : null;
  return { bytes, headers: response.headers, json, text };
}
