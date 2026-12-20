import assert from "node:assert/strict";
import test from "node:test";
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";

import {
    PWA_UPDATE_ACTIVATION_TIMEOUT_MS,
    PWA_UPDATE_DEFER_COOLDOWN_MS,
} from "../src/utils/pwaUpdate.ts";

const DIST_DIR = fileURLToPath(new URL("../dist/", import.meta.url));
const BASE_PATH = "/jetlag-helper/";
const MIME: Record<string, string> = {
    ".css": "text/css; charset=utf-8",
    ".geojson": "application/geo+json; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
};

type TestServer = {
    server: Server;
    baseUrl: string;
    setSwVersion(version: number): void;
    setIgnoreSkipWaiting(ignore: boolean): void;
};

async function startServer(): Promise<TestServer> {
    let swVersion = 1;
    let ignoreSkipWaiting = false;
    const server = createServer(async (req, res) => {
        try {
            const url = new URL(req.url ?? "/", "http://127.0.0.1");
            if (!url.pathname.startsWith(BASE_PATH)) {
                res.writeHead(404);
                res.end();
                return;
            }
            const asset = url.pathname.slice(BASE_PATH.length) || "index.html";
            if (asset === "sw.js") {
                const original = await readFile(join(DIST_DIR, "sw.js"), "utf8");
                const base = ignoreSkipWaiting
                    ? original.replace(/self\.skipWaiting\(\)/g, "false")
                    : original;
                if (ignoreSkipWaiting && base === original) {
                    throw new Error("Built service worker no longer calls skipWaiting");
                }
                const body = `${base}
self.addEventListener("message", (event) => {
    if (event.data && event.data.type === "TEST_SW_VERSION" && event.source) {
        event.source.postMessage({ type: "TEST_SW_VERSION", version: ${swVersion} });
    }
});
// test-version-${swVersion}
`;
                res.writeHead(200, {
                    "content-type": MIME[".js"],
                    "cache-control": "no-store",
                });
                res.end(body);
                return;
            }
            const filePath = join(DIST_DIR, asset);
            const body = await readFile(filePath);
            res.writeHead(200, {
                "content-type": MIME[extname(filePath)] ?? "application/octet-stream",
                "cache-control": "no-store",
            });
            res.end(body);
        } catch {
            res.writeHead(404);
            res.end();
        }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address !== "object") {
        throw new Error("Test server did not bind a port");
    }
    return {
        server,
        baseUrl: `http://127.0.0.1:${address.port}${BASE_PATH}`,
        setSwVersion(version) {
            swVersion = version;
        },
        setIgnoreSkipWaiting(ignore) {
            ignoreSkipWaiting = ignore;
        },
    };
}

async function launchBrowser(): Promise<Browser> {
    return chromium.launch({
        args: [
            "--use-gl=angle",
            "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader",
        ],
    });
}

async function openApp(browser: Browser, baseUrl: string): Promise<{
    context: BrowserContext;
    page: Page;
}> {
    const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        serviceWorkers: "allow",
    });
    // The test only needs the app shell; keep mapbox network calls local.
    await context.route(
        /^https?:\/\/(?!127\.0\.0\.1(?::\d+)?\/)/,
        async (route) => {
            const url = new URL(route.request().url());
            if (
                url.hostname === "api.mapbox.com" &&
                url.pathname.startsWith("/styles/v1/")
            ) {
                await route.fulfill({
                    headers: { "access-control-allow-origin": "*" },
                    json: { version: 8, sources: {}, layers: [] },
                });
                return;
            }
            await route.abort();
        }
    );
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.evaluate(() => navigator.serviceWorker.ready);
    return { context, page };
}

async function waitForControlled(page: Page) {
    await page.waitForFunction(
        () => Boolean(navigator.serviceWorker && navigator.serviceWorker.controller)
    );
    // Let the post-registration update monitor subscribe.
    await page.locator('[data-testid="nav-ask"]').waitFor();
    await page.waitForTimeout(300);
}

async function readActiveSwVersion(page: Page): Promise<number> {
    return page.evaluate(
        () =>
            new Promise<number>((resolve, reject) => {
                const timer = setTimeout(
                    () => reject(new Error("Service worker did not report a version")),
                    5_000
                );
                navigator.serviceWorker.addEventListener("message", (event) => {
                    const data = event.data as
                        | { type?: string; version?: number }
                        | undefined;
                    if (data?.type === "TEST_SW_VERSION" && typeof data.version === "number") {
                        clearTimeout(timer);
                        resolve(data.version);
                    }
                });
                navigator.serviceWorker.controller?.postMessage({
                    type: "TEST_SW_VERSION",
                });
            })
    );
}

test(
    "PWA update prompt appears on a returned-to app, defers safely and updates on acceptance",
    { timeout: 90_000 },
    async () => {
        const { server, baseUrl, setSwVersion } = await startServer();
        const browser = await launchBrowser();
        try {
            const { context, page } = await openApp(browser, baseUrl);
            try {
                // First install registers and activates without prompting.
                await page.waitForFunction(async () => {
                    const registration =
                        await navigator.serviceWorker.getRegistration();
                    return Boolean(
                        registration?.active &&
                            !registration.installing &&
                            !registration.waiting
                    );
                });
                await page.waitForTimeout(500);
                assert.equal(
                    await page.getByTestId("pwa-update-prompt").count(),
                    0,
                    "first install never prompts"
                );

                // Reload so the page is controlled by the first worker.
                await page.reload({ waitUntil: "domcontentloaded" });
                await waitForControlled(page);
                assert.equal(await page.evaluate(() => document.visibilityState), "visible");

                // A new release is discovered when the app returns to view.
                setSwVersion(2);
                await page.evaluate(() => {
                    document.dispatchEvent(new Event("visibilitychange"));
                });
                const prompt = page.getByTestId("pwa-update-prompt");
                await prompt.waitFor();
                await page.getByText("Update available").waitFor();
                assert.equal(
                    await page.evaluate(async () =>
                        Boolean((await navigator.serviceWorker.getRegistration())?.waiting)
                    ),
                    true,
                    "new worker waits for consent"
                );

                const box = await prompt.boundingBox();
                assert.ok(box);
                const right = box.x + box.width;
                const bottom = box.y + box.height;
                assert.ok(box.x >= 0 && box.y >= 0, `prompt on screen: ${JSON.stringify(box)}`);
                assert.ok(right <= 390 && bottom <= 844, `prompt inside viewport: ${JSON.stringify(box)}`);
                assert.ok(right <= 390 - 56, "prompt leaves map controls clear");
                for (const testId of ["pwa-update-accept", "pwa-update-defer"]) {
                    const buttonBox = await page.getByTestId(testId).boundingBox();
                    // Sub-pixel layout can round 44px down by a fraction.
                    assert.ok(
                        buttonBox && buttonBox.height >= 43.5,
                        `${testId} touch target: ${JSON.stringify(buttonBox)}`
                    );
                }

                // Narrow phones still fit every control without overflow.
                await page.setViewportSize({ width: 320, height: 568 });
                const narrow = await page.evaluate(() => {
                    const root = document.querySelector(
                        '[data-testid="pwa-update-prompt"]'
                    );
                    if (!root) throw new Error("Missing update prompt");
                    const rect = root.getBoundingClientRect();
                    const buttons = Array.from(root.querySelectorAll("button")).map(
                        (button) => {
                            const box = button.getBoundingClientRect();
                            return {
                                label: button.textContent,
                                left: box.left,
                                right: box.right,
                                top: box.top,
                                bottom: box.bottom,
                            };
                        }
                    );
                    return {
                        left: rect.left,
                        right: rect.right,
                        top: rect.top,
                        bottom: rect.bottom,
                        scrollWidth: root.scrollWidth,
                        clientWidth: root.clientWidth,
                        buttons,
                        documentWidth: document.documentElement.scrollWidth,
                    };
                });
                assert.ok(narrow.left >= 0 && narrow.right <= 320);
                assert.ok(narrow.top >= 0 && narrow.bottom <= 568);
                assert.ok(narrow.scrollWidth <= narrow.clientWidth + 1);
                assert.ok(narrow.documentWidth <= 320);
                for (const button of narrow.buttons) {
                    assert.ok(button.left >= narrow.left - 1, `${button.label} starts inside`);
                    assert.ok(button.right <= narrow.right + 1, `${button.label} ends inside`);
                }
                await page.setViewportSize({ width: 390, height: 844 });

                // Deferring hides the prompt without activating or reloading.
                await page.evaluate(() => {
                    (window as Window & { __beforeUpdate?: string }).__beforeUpdate =
                        "still-open";
                });
                await page.getByTestId("pwa-update-defer").click();
                await prompt.waitFor({ state: "detached" });
                await page.waitForTimeout(300);
                assert.equal(
                    await page.evaluate(
                        () =>
                            (window as Window & { __beforeUpdate?: string })
                                .__beforeUpdate
                    ),
                    "still-open",
                    "deferring does not reload"
                );
                assert.equal(
                    await page.evaluate(async () =>
                        Boolean((await navigator.serviceWorker.getRegistration())?.waiting)
                    ),
                    true,
                    "deferring keeps the new worker waiting"
                );

                // Later hides the same waiting update during the cooldown, then
                // reoffers it when the player returns after the cooldown.
                await page.evaluate(() => {
                    const realNow = Date.now;
                    Date.now = () => realNow() + 60_000;
                    window.dispatchEvent(new Event("focus"));
                    Date.now = realNow;
                });
                await page.waitForTimeout(200);
                assert.equal(
                    await prompt.count(),
                    0,
                    "Later hides the same update during its cooldown"
                );
                await page.evaluate((cooldownMs) => {
                    const realNow = Date.now;
                    Date.now = () => realNow() + cooldownMs;
                    document.dispatchEvent(new Event("visibilitychange"));
                    Date.now = realNow;
                }, PWA_UPDATE_DEFER_COOLDOWN_MS);
                await prompt.waitFor();
                assert.equal(
                    await page.evaluate(async () =>
                        Boolean((await navigator.serviceWorker.getRegistration())?.waiting)
                    ),
                    true,
                    "the reoffered update is still the waiting worker"
                );
                await page.getByTestId("pwa-update-defer").click();
                await prompt.waitFor({ state: "detached" });

                // A still newer release re-prompts after defer, and accepting
                // activates the waiting worker and reloads into it.
                setSwVersion(3);
                await page.evaluate(() => {
                    const realNow = Date.now;
                    Date.now = () => realNow() + 600_000;
                    window.dispatchEvent(new Event("focus"));
                    Date.now = realNow;
                });
                await prompt.waitFor();
                await page.evaluate(() => {
                    (window as Window & { __beforeUpdate?: string }).__beforeUpdate =
                        "before-accept";
                });
                await page.getByTestId("pwa-update-accept").click();
                await page.waitForFunction(
                    () =>
                        (window as Window & { __beforeUpdate?: string })
                            .__beforeUpdate === undefined
                );
                await page.waitForFunction(async () => {
                    const registration =
                        await navigator.serviceWorker.getRegistration();
                    return Boolean(
                        registration?.active &&
                            !registration.waiting &&
                            !registration.installing &&
                            navigator.serviceWorker.controller
                    );
                });
                assert.equal(await readActiveSwVersion(page), 3);
                assert.equal(
                    await page.getByTestId("pwa-update-prompt").count(),
                    0
                );
            } finally {
                await context.close();
            }
        } finally {
            await browser.close();
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    }
);

test(
    "an update that never activates times out from Updating with reload recovery",
    { timeout: 60_000 },
    async () => {
        const { server, baseUrl, setSwVersion, setIgnoreSkipWaiting } =
            await startServer();
        const browser = await launchBrowser();
        try {
            const { context, page } = await openApp(browser, baseUrl);
            try {
                await page.waitForFunction(async () => {
                    const registration =
                        await navigator.serviceWorker.getRegistration();
                    return Boolean(
                        registration?.active &&
                            !registration.installing &&
                            !registration.waiting
                    );
                });
                await page.reload({ waitUntil: "domcontentloaded" });
                await waitForControlled(page);

                // The new worker waits, but ignores the activation message.
                setIgnoreSkipWaiting(true);
                setSwVersion(2);
                await page.evaluate(() => {
                    document.dispatchEvent(new Event("visibilitychange"));
                });
                const prompt = page.getByTestId("pwa-update-prompt");
                await prompt.waitFor();

                await page.evaluate((timeoutMs) => {
                    const realSetTimeout = window.setTimeout;
                    window.setTimeout = ((
                        handler: TimerHandler,
                        timeout?: number,
                        ...args: unknown[]
                    ) =>
                        realSetTimeout(
                            handler,
                            timeout === timeoutMs ? 60 : timeout,
                            ...args
                        )) as typeof window.setTimeout;
                }, PWA_UPDATE_ACTIVATION_TIMEOUT_MS);

                await page.evaluate(() => {
                    (window as Window & { __beforeUpdate?: string }).__beforeUpdate =
                        "before-timeout";
                });
                await page.getByTestId("pwa-update-accept").click();
                await page.waitForFunction(() => {
                    const root = document.querySelector(
                        '[data-testid="pwa-update-prompt"]'
                    );
                    const accept = root?.querySelector<HTMLButtonElement>(
                        '[data-testid="pwa-update-accept"]'
                    );
                    return Boolean(
                        root &&
                            !root.hasAttribute("data-updating") &&
                            accept &&
                            !accept.disabled &&
                            /Reload/.test(accept.textContent ?? "")
                    );
                });
                const text = await prompt.textContent();
                assert.match(text ?? "", /didn’t finish/i);
                assert.equal(
                    await page.getByTestId("pwa-update-defer").isEnabled(),
                    true
                );
                assert.equal(
                    await page.evaluate(
                        () =>
                            (window as Window & { __beforeUpdate?: string })
                                .__beforeUpdate
                    ),
                    "before-timeout",
                    "the stalled activation did not reload on its own"
                );

                await page.getByTestId("pwa-update-accept").click();
                await page.waitForFunction(
                    () =>
                        (window as Window & { __beforeUpdate?: string })
                            .__beforeUpdate === undefined
                );
            } finally {
                await context.close();
            }
        } finally {
            await browser.close();
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    }
);
