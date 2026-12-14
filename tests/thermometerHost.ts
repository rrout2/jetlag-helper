import { fileURLToPath } from "node:url";
import { host } from "@anomaly/tear/mbt";
import { chromium, type Browser, type Page } from "playwright-core";
import type { SavedState } from "../src/utils/saveState";

export type ThermometerAction =
    | { op: "place" }
    | { op: "eliminate"; others?: boolean }
    | { op: "remove" }
    | { op: "reload" };

export type ThermometerSnapshot = {
    markers: number;
    /** Enabled clues, i.e. the eliminations/keeps still affecting the search. */
    eliminated: number;
    clues: number;
    activeClues: number;
};

export const MAP_URL = new URL("http://jetlag.localhost/jetlag-helper/");
const DIST_URL = new URL("../dist/", import.meta.url);
export const SAVE_DELAY_MS = 1_100;
export const MARKERS = ".mapboxgl-marker";
export const POPUP = ".mapboxgl-popup";

export async function launchPage(): Promise<{ browser: Browser; page: Page }> {
    const browser = await chromium.launch({
        args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });
    try {
        const context = await browser.newContext({
            viewport: { width: 800, height: 600 },
            serviceWorkers: "block",
        });
        // Substitute the two data services; keep the app and Mapbox renderer real.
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
            } else if (url.hostname === "data.sfgov.org") {
                await route.fulfill({
                    headers: { "access-control-allow-origin": "*" },
                    json: { type: "FeatureCollection", features: [] },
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

export async function openSettings(page: Page) {
    await page.getByRole("button", { name: "Map settings" }).click();
}

export async function closeSettings(page: Page) {
    // The Map and Thermometer selects add their own popover/backdrop while
    // closing, so dismiss the settings popover by its own backdrop.
    const settings = page.locator(".MuiPopover-root").filter({ hasText: "Dark Mode" });
    const backdrop = settings.locator(".MuiBackdrop-root");
    if (await backdrop.count()) {
        await backdrop.click({ position: { x: 60, y: 60 } });
    }
    await settings.first().waitFor({ state: "hidden" });
}

export async function setMapStatus(page: Page, status: string) {
    await openSettings(page);
    await page.getByRole("combobox").first().click();
    await page.getByRole("option", { name: status, exact: true }).click();
    await closeSettings(page);
}

/** Places a thermometer pair without opening its popup. Returns the pair's first marker index. */
export async function placeThermometerPair(page: Page): Promise<number> {
    const markers = page.locator(MARKERS);
    const before = await markers.count();
    const y = before === 0 ? 200 : 400;
    await openSettings(page);
    await page.getByRole("combobox").last().click();
    await page.getByRole("option", { name: "Custom" }).click();
    await page.getByText("Add", { exact: true }).click();
    await closeSettings(page);
    await page.getByText("Click to place first point").waitFor();
    await page.mouse.click(250, y);
    await page.getByText("Click to place second point").waitFor();
    await page.mouse.click(500, y);
    await page.getByText("Click to place second point").waitFor({ state: "hidden" });
    await markers.nth(before).waitFor();
    return before;
}

async function placePair(page: Page) {
    const before = await placeThermometerPair(page);
    const markers = page.locator(MARKERS);
    await markers.nth(before).click();
    const popup = page.locator(POPUP);
    await popup.waitFor();
    const eliminateLabel = await popup.getByRole("button").first().textContent();
    await page.mouse.click(60, 60);
    return eliminateLabel;
}

export const thermometer = host<
    { browser: Browser; page: Page },
    ThermometerAction,
    string | null,
    ThermometerSnapshot
>({
    open: launchPage,
    async act({ page }, action) {
        let reply: string | null = null;
        switch (action.op) {
            case "place":
                reply = await placePair(page);
                break;
            case "eliminate":
                await page.locator(MARKERS).first().click();
                await page.locator(POPUP).getByRole("button", {
                    name: action.others ? "Eliminate Others" : "Eliminate",
                    exact: true,
                }).click();
                break;
            case "remove":
                await openSettings(page);
                await page.getByText("T1", { exact: true }).locator("..").locator(".MuiChip-deleteIcon").click();
                await closeSettings(page);
                break;
            case "reload":
                await page.reload();
                await page.locator(MARKERS).first().waitFor();
                break;
        }
        await page.clock.fastForward(SAVE_DELAY_MS);
        return reply;
    },
    async observe({ page }) {
        const clues = await page.evaluate(() => {
            const raw = localStorage.getItem("jetlag-helper-state");
            if (!raw) return { total: 0, active: 0 };
            const saved = JSON.parse(raw) as SavedState;
            const entries = saved.clues ?? [];
            return {
                total: entries.length,
                active: entries.filter((clue) => clue.enabled).length,
            };
        });
        return {
            markers: await page.locator(MARKERS).count(),
            eliminated: clues.active,
            clues: clues.total,
            activeClues: clues.active,
        };
    },
    close: ({ browser }) => browser.close(),
});
