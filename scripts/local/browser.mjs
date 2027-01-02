// Drives a real, separate Chrome on the local site, the way a person would: finds things by the words on them, clicks and
// types with real mouse and keyboard events, and fails when something is covered, missing or broken.
//
//   const browser = await openBrowser({ keys });
//   const page = await browser.page({ as: "seller@liber.test", width: 1440 });      // leave `as` out for a guest
//   await page.go("/seller/properties");
//   await page.click("Add a home");  await page.fill("Price", "1,150,000");  await page.press("Enter");
//   await page.see("Saved");  await page.shot("after-saving.webp");
//   console.log(page.problems());  await browser.close();
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { loginCode } from "./login-code.mjs";
import { PASSWORD } from "./people.mjs";
import { BUILT, SITE_URL } from "./stack.mjs";

const { createServerClient } = createRequire(new URL("../../apps/web/package.json", import.meta.url))("@supabase/ssr");
const CHROME = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"];
const ANSWERS_WITHIN = 100_000;
const HEIGHTS = { 375: 812, 390: 844, 768: 1024 };

/** Session cookies for a test person, straight from the local Supabase. */
export async function signIn(keys, email, password = PASSWORD) {
  const jar = new Map();
  const client = createServerClient(keys.API_URL, keys.SERVICE_ROLE_KEY, {
    cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (cookies) => { for (const { name, value } of cookies) jar.set(name, value); } },
  });
  // An admin's code ends the logins that have not shown one yet, so two at the same moment can push each other out.
  for (let left = 3; ; left -= 1) {
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw new Error(`${email} could not sign in: ${error.message}`);
    const factor = data.user.factors?.find(({ status }) => status === "verified");
    const { error: refused } = factor ? await client.auth.mfa.challengeAndVerify({ code: loginCode(), factorId: factor.id }) : {};
    if (!refused) break;
    if (left === 1) throw new Error(`${email} could not enter the login code: ${refused.message}`);
  }
  return [...jar].filter(([, value]) => value).map(([name, value]) => ({ name, value }));
}

export async function openBrowser({ keys } = {}) {
  const executable = CHROME.find((file) => file && existsSync(file));
  if (!executable) throw new Error("Chrome was not found. Set CHROME_PATH to it.");
  const profile = mkdtempSync(path.join(tmpdir(), "liber-browser-"));
  const chrome = spawn(executable, [
    "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
    "--disable-extensions", "--mute-audio", "--hide-scrollbars", "--force-color-profile=srgb",
    "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "about:blank",
  ], { stdio: "ignore" });
  const connection = await connect(profile);
  const people = new Map();
  const contextOf = (who, cookies) => {
    const key = who ?? "guest";
    if (!people.has(key)) people.set(key, (async () => {
      const { browserContextId } = await connection.send("Target.createBrowserContext");
      const session = cookies ?? (who ? await signIn(keys, who) : []);
      if (session.length) await connection.send("Storage.setCookies", { browserContextId, cookies: session.map(({ name, value }) => ({ domain: "localhost", httpOnly: true, name, path: "/", sameSite: "Lax", value })) });
      return browserContextId;
    })());
    return people.get(key);
  };
  return {
    async close() {
      // Chrome holds files in its folder until it has ended, and 30 to 90 MB would stay behind.
      const ended = new Promise((resolve) => { chrome.once("exit", resolve); });
      const late = sleep(10_000);
      // It can be gone before it has answered.
      await Promise.race([connection.send("Browser.close").catch(() => chrome.kill()), ended, late]);
      await Promise.race([ended, late]);
      try { rmSync(profile, { force: true, maxRetries: 10, recursive: true, retryDelay: 200 }); } catch { /* Something else still holds a file of it. */ }
    },
    /** A tab. People keep their own cookies, so two of them can use the site at once. */
    async page({ as: who, cookies, height, width = 1440 } = {}) {
      return openPage(connection, await contextOf(who, cookies), { height: height ?? HEIGHTS[width] ?? 900, width });
    },
  };
}

async function openPage(connection, browserContextId, { height, width }) {
  // A window of its own, treated as the one in front: Chrome stops drawing in tabs nobody sees, and React then never shows what has loaded.
  const { targetId } = await connection.send("Target.createTarget", { browserContextId, newWindow: true, url: "about:blank" });
  const { sessionId } = await connection.send("Target.attachToTarget", { flatten: true, targetId });
  const events = [];
  let lostModule = false;
  let isHolding = false;
  const send = (method, params) => connection.send(method, params, sessionId);
  /** What the site has not answered yet: request → the document that asks, and whether it sends something. */
  let waiting = new Map();
  /** What this page asked for and never got. */
  const lost = [];
  let lastRequest = Date.now();
  connection.listen(sessionId, ({ method, params }) => {
    // One that Next.js asks for once the first ones are there is let through.
    if (method === "Fetch.requestPaused" && !isHolding) send("Fetch.continueRequest", { requestId: params.requestId }).catch(() => {});
    // Only the site's own: the street map keeps loading, and some of its requests never say that they are done.
    if (method === "Network.requestWillBeSent" && params.request.url.startsWith(SITE_URL)) { waiting.set(params.requestId, { asker: params.loaderId, at: Date.now(), sends: params.request.method !== "GET", what: `${params.request.method} ${params.request.url.slice(SITE_URL.length)}` }); lastRequest = Date.now(); }
    if (method === "Network.responseReceived" && waiting.has(params.requestId)) waiting.get(params.requestId).sends = false;
    // Some parts of a page stay away without a word when their request fails, so whoever looks for them has to be told.
    if (method === "Network.loadingFailed" && !params.canceled && waiting.has(params.requestId)) lost.push(`${waiting.get(params.requestId).what} (${params.errorText})`);
    if ((method === "Network.loadingFinished" || method === "Network.loadingFailed") && waiting.delete(params.requestId)) lastRequest = Date.now();
    // What the page before was still asking for never says that it ended.
    if (method === "Page.frameNavigated" && !params.frame.parentId) for (const [request, { asker }] of waiting) if (asker !== params.frame.loaderId) waiting.delete(request);
    // "Leave site?" and its like: the browser waits for an answer, and so would whoever drives it.
    if (method === "Page.javascriptDialogOpening") {
      events.push(`The page asked before leaving: ${params.type} ${params.message}`.trim());
      send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
    }
    const problem = problemOf(method, params);
    if (problem === LOST_MODULE) lostModule = true;
    else if (problem) events.push(problem);
  });
  for (const domain of ["Page", "Network", "Runtime", "Log", "DOM"]) await send(`${domain}.enable`);
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Emulation.setDeviceMetricsOverride", { deviceScaleFactor: 1, height, mobile: width < 768, width });
  if (width < 768) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(${helpers})()` });

  const evaluate = async (expression) => {
    const { exceptionDetails, result } = await send("Runtime.evaluate", { awaitPromise: true, expression, returnByValue: true, userGesture: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  /** For whoever reads why something failed: did the last presses arrive, which requests got lost, and which answers are missing? */
  const lately = async () => {
    const presses = await evaluate("window.__see?.presses ?? []").catch(() => []);
    const missing = [...waiting.values()].map(({ at, what }) => `${what} (${((Date.now() - at) / 1000).toFixed(1)} s)`);
    return `${presses.length ? ` Last presses: ${presses.join(", ")}.` : ""}${lost.length ? ` Lost: ${lost.slice(-3).join(", ")}.` : ""}${missing.length ? ` Not answered yet: ${missing.join(", ")}.` : ""}`;
  };
  /** Runs a page helper until it answers something, for at most `seconds`. */
  const until = async (name, args, explain, seconds = 12) => {
    const end = Date.now() + seconds * 1000;
    for (;;) {
      const found = await evaluate(`window.__see?.${name}(...${JSON.stringify(args)})`).catch(() => null);
      if (found) return found;
      if (Date.now() > end) {
        const { at, text } = await evaluate("({ at: location.pathname + location.search, text: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 600) })").catch(() => ({ at: "?", text: "?" }));
        throw new Error(`${explain} (on ${at}).${await lately()} The page says: ${text}`);
      }
      await sleep(80);
    }
  };
  /** The place of something once it stands still: sheets and menus slide in. */
  const placeOf = async (args, explain) => {
    let at = await until("place", args, explain);
    for (let tries = 0; tries < 25; tries += 1) {
      await sleep(40);
      const now = await until("place", args, explain);
      if (now.x === at.x && now.y === at.y) return now;
      at = now;
    }
    return at;
  };
  let last = { at: 0, x: 0, y: 0 };
  /** `clickCount` 2 is the second half of a double click. Without it the page must not take it for one: apps/web/lib/second-click.ts. */
  const wait = ({ x, y }) => (Math.hypot(x - last.x, y - last.y) < 24 ? Math.max(0, last.at + 520 - Date.now()) : 0);
  const mouse = async (x, y, clickCount = 1) => {
    if (clickCount === 1) await sleep(wait({ x, y }));
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { button: "left", clickCount, type, x, y });
    // Afterwards: on a busy computer the press lands a good while after it was sent.
    last = { at: Date.now(), x, y };
  };
  const KEYS = { ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, ArrowUp: 38, Backspace: 8, End: 35, Enter: 13, Escape: 27, Home: 36, Space: 32, Tab: 9 };

  const visit = async (address, early) => {
    lostModule = false;
    lost.length = 0;
    waiting = new Map();
    const loaded = new Promise((resolve) => connection.listen(sessionId, ({ method }) => { if (method === "Page.loadEventFired") resolve(); }));
    const answer = new Promise((resolve) => connection.listen(sessionId, ({ method, params }) => { if (method === "Network.responseReceived" && params.type === "Document") resolve(params.response.status); }));
    if (early) {
      isHolding = true;
      await send("Fetch.enable", { patterns: [{ urlPattern: "*/_next/static/*.js*" }] });
    }
    try {
      const { errorText } = await send("Page.navigate", { url: new URL(address, SITE_URL).href });
      if (errorText) throw new Error(`${address}: ${errorText}`);
      if (early && await Promise.race([answer, sleep(60_000)]) < 500) await early();
    } finally {
      isHolding = false;
      if (early) await send("Fetch.disable"); // which lets all of them go on
    }
    await Promise.race([loaded, sleep(60_000)]);
    await page.settle();
    return Promise.race([answer, sleep(500)]);
  };

  const page = {
    /**
     * Clicks a button, link, option, tab or field by its words (or "css=…"). Fails when something covers it. `twice`: as
     * people do who double-click everything. `early`: before the scripts are there.
     */
    async click(words, { early = false, nth = 0, twice = false } = {}) {
      const look = () => placeOf([words, nth, "", early], `Nothing to click called "${words}"`);
      let { x, y } = await look();
      // Looked for again after the wait: the page went on meanwhile.
      const pause = wait({ x, y });
      if (pause) { await sleep(pause); ({ x, y } = await look()); }
      await mouse(x, y);
      if (!twice) return;
      await sleep(130);
      await mouse(x, y, 2);
    },
    close: () => connection.send("Target.closeTarget", { targetId }).catch(() => {}),
    /** Waits until everything that the server sends can be seen, also without scripts. */
    async drawn() {
      await until("drawn", [], "The page never had its content");
      await sleep(250);
    },
    evaluate,
    /**
     * Types into the field with this label, replacing what is there. Key by key as people do, because a field that tidies what
     * is typed can go wrong in between; only long texts are put in at once.
     */
    async fill(label, value, { early = false, nth = 0 } = {}) {
      const { x, y } = await placeOf([label, nth, "field", early], `No field called "${label}"`);
      await mouse(x, y);
      await evaluate("document.activeElement?.select?.()");
      const text = String(value);
      if (!text) return page.press("Backspace");
      if (text.length > 60 || text.includes("\n")) return send("Input.insertText", { text });
      for (const key of text) await page.press(key === " " ? "Space" : key);
    },
    /** Waits until this text is no longer visible. */
    gone: (text, { seconds } = {}) => until("gone", [text], `"${text}" did not go away`, seconds),
    /** `early` runs as on a slow line: while the page can be seen and none of its scripts are there yet. */
    async go(address, { early, status } = {}) {
      let got = await visit(address, early);
      // The development server answers with an error while a file anywhere is half written, and right afterwards. That passes,
      // so any error there is looked at three times. The built site has no such excuse.
      for (let tries = 0; got === 500 && !BUILT && tries < 15; tries += 1) {
        const broken = await evaluate(`JSON.parse(document.getElementById("__NEXT_DATA__")?.textContent ?? "{}").err?.message ?? ""`).catch(() => "");
        const isHalfWritten = /^\.\/(apps|packages)\//.test(broken);
        if (!isHalfWritten && tries === 2) break;
        if (isHalfWritten && tries === 14) throw new Error(`The site does not compile: ${broken.split("\n").slice(0, 2).join(" ")}`);
        await sleep(2500);
        events.length = 0;
        got = await visit(address, early);
      }
      if (status && got !== status) throw new Error(`${address} answered ${got} instead of ${status}.`);
      return got;
    },

    /** Holds the mouse over something, for hover cards and tooltips. */
    async hover(words) {
      const { x, y } = await placeOf([words, 0], `Nothing called "${words}" to point at`);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    },
    /** Where this person is, [latitude, longitude], for a browser that may tell the site. Null: it may not. */
    async locate(at) {
      await connection.send("Browser.setPermission", { browserContextId, origin: SITE_URL, permission: { name: "geolocation" }, setting: at ? "granted" : "denied" });
      if (at) await send("Emulation.setGeolocationOverride", { accuracy: 20, latitude: at[0], longitude: at[1] });
    },
    /** "Enter", "Escape", "Tab", "Shift+Tab", "ArrowDown", or one character. */
    async press(key, times = 1) {
      const [name, shift] = key.startsWith("Shift+") ? [key.slice(6), 8] : [key, 0];
      // Only letters and digits have their character's own number: 46 is "." as a character and Delete as a key.
      const code = KEYS[name] ?? (/^[a-z0-9]$/i.test(name) ? name.toUpperCase().charCodeAt(0) : 0);
      const text = name === "Enter" ? "\r" : name === "Space" ? " " : name.length === 1 ? name : undefined;
      for (let count = 0; count < times; count += 1) {
        await send("Input.dispatchKeyEvent", { code: name, key: name === "Space" ? " " : name, modifiers: shift, text, type: text ? "keyDown" : "rawKeyDown", windowsVirtualKeyCode: code });
        await send("Input.dispatchKeyEvent", { code: name, key: name === "Space" ? " " : name, modifiers: shift, type: "keyUp", windowsVirtualKeyCode: code });
      }
    },
    /** What looks one way or the other on this page, depending on which style file was loaded last. */
    looks: () => evaluate("window.__see?.undecided() ?? []"),
    /** What has changed its place since the page began, by itself and not because somebody pressed or typed something. */
    moves: () => evaluate("window.__see?.moves ?? []"),
    /** What went wrong in this tab so far: script errors, console errors, failed requests. */
    problems: () => [...new Set(events)],
    /**
     * Waits for what somebody else did to show up by itself, usually a second later. The live service forgets what happens
     * while it connects to the database anew, here every ten minutes. Then a page finds out within a minute.
     */
    hear: (text) => until("sees", [text, false], `"${text}" did not show up by itself`, 75),
    /** Waits until this text (or RegExp source with `pattern: true`) is visible. */
    see: (text, { pattern = false, seconds } = {}) => until("sees", [text, pattern], `"${text}" is not on the page`, seconds),
    select: (label, option) => until("choose", [label, option], `No choice "${option}" in "${label}"`),
    send,
    /** Waits until the page is quiet: nothing loading for a moment, and whatever was sent has its answer. */
    async settle(seconds = 10) {
      const end = Date.now() + seconds * 1000;
      await sleep(100); // what a press has just set off is on its way by then
      const isQuiet = () => waiting.size <= 1 && ![...waiting.values()].some(({ sends }) => sends) && Date.now() - lastRequest > 350;
      while (Date.now() < end && !isQuiet()) await sleep(50);
    },
    async shot(file, { full = false } = {}) {
      const { cssContentSize } = await send("Page.getLayoutMetrics");
      const { data } = await send("Page.captureScreenshot", {
        format: "webp", quality: 82, ...(full && cssContentSize.height > height ? { captureBeyondViewport: true, clip: { height: Math.min(cssContentSize.height, 5000), scale: 1, width, x: 0, y: 0 } } : {}),
      });
      writeFileSync(file, Buffer.from(data, "base64"));
    },
    size: async (newWidth, newHeight = HEIGHTS[newWidth] ?? 900) => {
      await send("Emulation.setDeviceMetricsOverride", { deviceScaleFactor: 1, height: newHeight, mobile: newWidth < 768, width: newWidth });
    },
    text: () => evaluate("document.body.innerText"),
    /** Gives files to the file input with this label (or "css=…"). */
    async upload(label, ...files) {
      await until("mark", [label], `No file field called "${label}"`);
      const { root } = await send("DOM.getDocument", { depth: 0 });
      const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector: "[data-driven-file]" });
      await send("DOM.setFileInputFiles", { files: files.map((file) => path.resolve(file)), nodeId });
    },
    url: () => evaluate("location.pathname + location.search"),
    /** Waits until the address matches: a string for the exact path, or a RegExp. */
    async at(where, seconds = 20) {
      const end = Date.now() + seconds * 1000;
      for (;;) {
        const now = await page.url().catch(() => "");
        if (where instanceof RegExp ? where.test(now) : now === where || now.split("?")[0] === where) return now;
        if (Date.now() > end) throw new Error(`Expected to be on ${where}, but this is ${now}.${await lately()} The page says: ${(await page.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 500)}`);
        await sleep(80);
      }
    },
  };
  return page;
}

/** The development server loses modules while somebody saves a file. No fault of the page, and a real build has them all. */
const LOST_MODULE = "module factory is not available";

function problemOf(method, params) {
  if (method === "Runtime.exceptionThrown") {
    const words = params.exceptionDetails.exception?.description ?? params.exceptionDetails.text;
    if (words.includes(LOST_MODULE)) return LOST_MODULE;
    const lines = words.split("\n").map((line) => line.trim()).filter(Boolean);
    // Where the browser's page differs from the server's: the lines of React's comparison, "+" in the browser, "-" on the server.
    const differs = lines.slice(lines.findIndex((line) => line.includes("hydration-mismatch")) + 1).filter((line) => /^[+-] /.test(line));
    return `script error: ${lines.slice(0, 2).join(" ").slice(0, 300)}${words.includes("hydration-mismatch") ? ` … ${differs.slice(0, 6).join(" ").slice(0, 400)}` : ""}`;
  }
  if (method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(params.type)) return `console ${params.type}: ${params.args.map((arg) => arg.value ?? arg.description ?? "").join(" ").replace(/\s+/g, " ").slice(0, 300)}`;
  // The development server labels this file wrongly; it does not exist in a real build.
  if (method === "Log.entryAdded" && params.entry.text.includes("_clientMiddlewareManifest.js")) return null;
  if (method === "Log.entryAdded" && params.entry.level === "error") return `${params.entry.text.slice(0, 300)} ${(params.entry.url ?? "").slice(0, 160)}`.trim();
  return null;
}

async function connect(profile) {
  const file = path.join(profile, "DevToolsActivePort");
  for (let tries = 0; !existsSync(file) || !readFileSync(file, "utf8").includes("\n"); tries += 1) {
    if (tries > 150) throw new Error("Chrome did not start.");
    await sleep(100);
  }
  const [port, route] = readFileSync(file, "utf8").split("\n");
  const socket = new WebSocket(`ws://127.0.0.1:${port}${route.trim()}`);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error("Chrome did not answer.")); });
  const pending = new Map();
  const listeners = new Map();
  let last = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (!message.id) { for (const listener of listeners.get(message.sessionId) ?? []) listener(message); return; }
    const { reject, resolve } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
  };
  return {
    listen: (sessionId, listener) => { listeners.set(sessionId, [...(listeners.get(sessionId) ?? []), listener]); },
    // Now and then Chrome never answers a press. A walk that fails is better than one that hangs.
    send: (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      const id = last += 1;
      const late = setTimeout(() => reject(new Error(`Chrome did not answer ${method} ${JSON.stringify(params).slice(0, 200)}.`)), ANSWERS_WITHIN);
      pending.set(id, { reject: (error) => { clearTimeout(late); reject(error); }, resolve: (result) => { clearTimeout(late); resolve(result); } });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    }),
  };
}

/** Runs inside every page: finds things by the words a person or a screen reader gets. */
function helpers() {
  // The development server reloads open pages whenever a file changes, and when it greets them again after a restart, which it does by
  // itself once it has used a lot of memory. A check looks at one state of a page, so it asks for a new one itself.
  let greeted = false;
  const reloads = (data) => {
    const kind = typeof data === "string" ? /^\{"type":"([\w-]+)"/.exec(data)?.[1] : "";
    const again = greeted && kind === "turbopack-connected";
    greeted ||= kind === "turbopack-connected";
    return again || ["addedPage", "reloadPage", "removedPage", "serverComponentChanges", "staticParamsChanged", "turbopack-message"].includes(kind);
  };
  const Socket = window.WebSocket;
  const onmessage = Object.getOwnPropertyDescriptor(Socket.prototype, "onmessage");
  window.WebSocket = class extends Socket {
    get onmessage() { return onmessage.get.call(this); }
    set onmessage(listener) {
      onmessage.set.call(this, (event) => { if (!reloads(event.data)) listener?.call(this, event); });
    }
  };
  const moves = [];
  new PerformanceObserver((list) => {
    for (const { hadRecentInput, sources, value } of list.getEntries()) {
      // The end of the page follows its content, and nobody knows how long that will be.
      const [first] = sources.filter(({ node }) => !(node?.nodeType === 1 ? node : node?.parentElement)?.closest("footer"));
      const place = ({ x, y }) => `${Math.round(x)},${Math.round(y)}`;
      if (first && !hadRecentInput && value > 0.0005) moves.push(`${first.node?.nodeName} "${(first.node?.textContent ?? "").slice(0, 60)}" ${place(first.previousRect)} → ${place(first.currentRect)} (${value.toFixed(4)})`);
    }
  }).observe({ buffered: true, type: "layout-shift" });
  const tidy = (text) => (text ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const shown = (element) => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.display !== "none" && !element.closest("[inert]");
  };
  const named = (element) => tidy(
    element.getAttribute("aria-label")
    || (element.getAttribute("aria-labelledby") ?? "").split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim()
    || (element.labels?.length ? [...element.labels].map((label) => label.textContent).join(" ") : "")
    || (/^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName) ? "" : element.textContent) || element.querySelector?.("img[alt]")?.alt || element.title || element.placeholder,
  );
  const FIELDS = "input:not([type=hidden]), textarea, select, [contenteditable=true], [role=combobox], [role=textbox], [role=slider], [role=spinbutton]";
  const CLICKS = `a[href], button, summary, label, [role=button], [role=link], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], [role=option], [role=tab], [role=radio], [role=checkbox], [role=switch], ${FIELDS}`;
  const pick = (words, nth, kind) => {
    if (words.startsWith("css=")) return [...document.querySelectorAll(words.slice(4))].filter(shown)[nth];
    const wanted = tidy(words);
    // Whatever is on top is what a person would mean: an open dialog, menu or popover first.
    const layers = [...document.querySelectorAll("dialog[open], [popover]:popover-open, [role=dialog], [role=menu], [role=listbox]")].filter(shown).reverse();
    for (const scope of [...layers, document]) {
      const all = [...scope.querySelectorAll(kind === "field" ? FIELDS : CLICKS)].filter(shown);
      for (const fits of [(name) => name === wanted, (name) => name.startsWith(wanted), (name) => name.includes(wanted)]) {
        const found = all.filter((element) => fits(named(element)));
        // A label only counts when nothing else has the name.
        const real = found.filter((element) => element.tagName !== "LABEL");
        const list = real.length ? real : found;
        if (list.length > nth) return list[nth];
      }
    }
    return undefined;
  };
  /** An animation that ends by itself, unlike the ones that follow scrolling or go round for as long as something loads. */
  const slides = (animation) => animation instanceof CSSAnimation && animation.playState === "running" && animation.timeline === document.timeline && animation.effect.getComputedTiming().endTime < 5_000;
  /** The last three presses, as the page heard them. */
  const presses = [];
  addEventListener("click", (event) => {
    const { detail, isTrusted, target } = event;
    if (!isTrusted) return;
    const control = target.closest?.("a, button, input, label, select, summary, textarea") ?? target;
    const at = performance.now();
    // Somebody who takes a press over says so later than this.
    setTimeout(() => {
      presses.push(`"${tidy(control.innerText || control.getAttribute("aria-label") || control.name || control.tagName).slice(0, 40)}" at ${(at / 1000).toFixed(1)} s${detail > 1 ? `, the ${detail}. at once` : ""}${event.defaultPrevented ? ", taken over" : ""}`);
      if (presses.length > 3) presses.shift();
    });
  }, true);
  window.__see = {
    presses,
    choose(label, option) {
      const select = pick(label, 0, "field");
      const entry = select?.options && [...select.options].find((each) => tidy(each.textContent) === tidy(option) || each.value === option);
      if (!entry) return false;
      select.focus();
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, entry.value);
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    },
    drawn: () => document.readyState !== "loading" && !document.querySelector("main .skeleton"),
    gone: (text) => !tidy(document.body.innerText).includes(tidy(text)),
    mark(label) {
      const element = label.startsWith("css=") ? document.querySelector(label.slice(4)) : [...document.querySelectorAll("input[type=file]")].find((input) => named(input).includes(tidy(label)));
      // What the server sends later is there before it is shown. Nobody can choose a file in it yet.
      if (element?.parentElement.closest("[hidden]")) return false;
      document.querySelector("[data-driven-file]")?.removeAttribute("data-driven-file");
      element?.setAttribute("data-driven-file", "");
      return Boolean(element);
    },
    moves,
    place(words, nth, kind, early) {
      const element = pick(words, nth, kind);
      // `data-early`: a button that ends something takes no press in its first half second.
      if (!element || element.disabled || element.getAttribute("aria-disabled") === "true" || element.closest("[data-early]")) return null;
      // What still slides in is somewhere else by the time the press arrives.
      for (let part = element; part; part = part.parentElement) if (part.getAnimations().some(slides)) return null;
      // Until React has taken over a part, a press on it reaches only the browser: a link loads the whole next page then.
      if (!early && !Object.keys(element).some((key) => key.startsWith("__reactFiber")) && !element.closest(".mapboxgl-map")) return null;
      element.scrollIntoView({ behavior: "instant", block: "center", inline: "center" });
      // A visually hidden radio or checkbox is clicked through its label, as people do.
      const box = element.getBoundingClientRect();
      const target = (box.width < 6 || box.height < 6 || getComputedStyle(element).opacity === "0") && element.labels?.length ? element.labels[0] : element;
      const { bottom, left, right, top } = [...target.getClientRects()][0] ?? target.getBoundingClientRect();
      const x = Math.min(innerWidth - 2, Math.max(2, (left + right) / 2));
      const y = Math.min(innerHeight - 2, Math.max(2, (top + bottom) / 2));
      const hit = document.elementFromPoint(x, y);
      if (!hit || !(target.contains(hit) || hit.contains(target) || element.contains(hit) || [...(element.labels ?? [])].some((label) => label.contains(hit)))) return null;
      return { x, y };
    },
    // Not while something still fades (components/ui/leave.ts): its picture has the words of the page that was there before.
    sees: (text, pattern) => !document.querySelector("[data-leaving]") && (pattern ? new RegExp(text, "i").test(document.body.innerText) : tidy(document.body.innerText).includes(tidy(text))),
    /** Two CSS modules set one property of one element with the same weight: a part and whoever gave it a `className`. */
    undecided() {
      const MODULE = /([\w-]+?)-module__[\w-]+?__([\w-]+)/;
      const split = (text, at) => {
        const parts = [""];
        let depth = 0;
        for (const char of text) {
          depth += char === "(" ? 1 : char === ")" ? -1 : 0;
          if (!depth && at.test(char)) parts.push(""); else parts[parts.length - 1] += char;
        }
        return parts.map((part) => part.trim()).filter(Boolean);
      };
      const count = (text, pattern) => (text.match(pattern) ?? []).length;
      const weigh = (selector) => {
        const text = selector.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, "").replace(/:(?:is|not|has)\(/g, "(");
        return count(text, /#[\w-]+/g) * 1e4 + count(text, /\.[\w-]+|\[[^\]]+\]|(?<!:):(?!:)[\w-]+/g) * 100 + count(text, /(?:^|[\s>+~(,])[a-z][\w-]*/gi);
      };
      const rules = [];
      const read = (list) => {
        for (const rule of list) {
          // Shared styles are in layers, which always weigh less than a module.
          if (rule instanceof CSSLayerBlockRule || (rule instanceof CSSMediaRule && !matchMedia(rule.conditionText).matches)) continue;
          if (rule instanceof CSSSupportsRule && !CSS.supports(rule.conditionText)) continue;
          if (!(rule instanceof CSSStyleRule)) { if (rule.cssRules) read(rule.cssRules); continue; }
          for (const selector of split(rule.selectorText, /,/)) {
            const [, file, name] = MODULE.exec(split(selector, /[\s>+~]/).at(-1)) ?? [];
            if (file && !selector.includes("::")) rules.push({ file, name: `${file}.${name}`, selector, style: rule.style, weight: weigh(selector) });
          }
        }
      };
      for (const sheet of document.styleSheets) read(sheet.cssRules);
      const found = new Map();
      for (const element of document.querySelectorAll("[class*='-module__']")) {
        const files = new Set([...element.classList].map((name) => MODULE.exec(name)?.[1]).filter(Boolean));
        if (files.size < 2) continue;
        const strongest = new Map();
        for (const { file, name, selector, style, weight } of rules) {
          if (!files.has(file) || !element.matches(selector)) continue;
          for (const property of style) {
            const one = { file, name, value: style.getPropertyValue(property), weight: weight + (style.getPropertyPriority(property) ? 1e6 : 0) };
            const known = strongest.get(property);
            if (known?.weight === one.weight && known.file !== file && known.value !== one.value) found.set(`${known.name} and ${name}`, property);
            if (!known || one.weight >= known.weight) strongest.set(property, one);
          }
        }
      }
      return [...found].map(([both, property]) => `${both} (${property})`);
    },
  };
}
