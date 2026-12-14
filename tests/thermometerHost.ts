import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright-core";

export const MAP_URL = new URL("http://jetlag.localhost/jetlag-helper/");
const DIST_URL = new URL("../dist/", import.meta.url);
export const SAVE_DELAY_MS = 1_100;

export async function launchPage(): Promise<{ browser: Browser; page: Page }> {
    const browser = await chromium.launch({
        args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });
    try {
        const context = await browser.newContext({
            viewport: { width: 800, height: 600 },
            serviceWorkers: "block",
        });
        // Substitute the basemap; serve the real app and district boundaries.
        await context.route(/^https?:/, async (route) => {
            const url = new URL(route.request().url());
            if (url.origin === MAP_URL.origin && url.pathname.startsWith(MAP_URL.pathname)) {
                const asset = url.pathname.slice(MAP_URL.pathname.length) || "index.html";
                await route.fulfill({ path: fileURLToPath(new URL(`./${asset}`, DIST_URL)) });
            } else if (url.hostname === "api.mapbox.com" && url.pathname.startsWith("/styles/v1/")) {
                await route.fulfill({
                    headers: { "access-control-allow-origin": "*" },
                    json: { version: 8, sources: {}, layers: [] },
                });
            } else {
                await route.abort();
            }
        });
        const page = await context.newPage();
        page.setDefaultTimeout(5_000);
        await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
        await page.goto(MAP_URL.href);
        await page.locator(".mapboxgl-canvas").waitFor();
        return { browser, page };
    } catch (error) {
        await browser.close();
        throw error;
    }
}
