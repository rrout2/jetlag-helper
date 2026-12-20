import { fileURLToPath } from "node:url";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";

import {
    MAP_URL,
    deployedUrl,
    harnessInitScript,
    openDeployedUrl,
    resolveHarnessDefaults,
    type HarnessOptions,
} from "./exchangeHarness.ts";

export { MAP_URL };

const DIST_URL = new URL("../dist/", import.meta.url);
export const SAVE_DELAY_MS = 1_100;
const BROWSER_ARGS = [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
];

export type LaunchOptions = HarnessOptions & {
    /** Initial link to open under the deployed base; defaults to the map. */
    url?: string | URL;
    /** Wait for the Seeker map canvas during the initial open; false for non-map routes. */
    waitForCanvas?: boolean;
    viewport?: { width: number; height: number };
    deviceScaleFactor?: number;
    isMobile?: boolean;
    hasTouch?: boolean;
    reducedMotion?: "reduce" | "no-preference";
};

export type RenderedDevice = {
    browser: Browser;
    context: BrowserContext;
    page: Page;
    openUrl(url: string | URL): Promise<URL>;
};

async function routeDeployedApp(context: BrowserContext): Promise<void> {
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
}

/**
 * Create one isolated app instance (its own browser context and local state)
 * in an already launched browser, configured with the exchange harness and
 * opened at the requested deployed-base URL.
 */
export async function launchDevice(
    browser: Browser,
    options: LaunchOptions = {}
): Promise<RenderedDevice> {
    const context = await browser.newContext({
        viewport: options.viewport ?? { width: 800, height: 600 },
        deviceScaleFactor: options.deviceScaleFactor ?? 1,
        isMobile: options.isMobile,
        hasTouch: options.hasTouch,
        reducedMotion: options.reducedMotion,
        serviceWorkers: "block",
    });
    try {
        await routeDeployedApp(context);
        await context.addInitScript({
            content: harnessInitScript(resolveHarnessDefaults(options)),
        });
        const page = await context.newPage();
        page.setDefaultTimeout(5_000);
        await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
        const waitForCanvas = options.waitForCanvas !== false;
        const openUrl = async (url: string | URL): Promise<URL> => {
            if (waitForCanvas) return openDeployedUrl(page, url);
            const target = deployedUrl(url);
            await page.goto(target.href);
            return target;
        };
        const device: RenderedDevice = {
            browser,
            context,
            page,
            openUrl,
        };
        await device.openUrl(options.url ?? MAP_URL.href);
        return device;
    } catch (error) {
        await context.close();
        throw error;
    }
}

/** Fresh browser and isolated app instance for a journey host. */
export async function launchPage(options: LaunchOptions = {}): Promise<RenderedDevice> {
    const browser = await chromium.launch({ args: BROWSER_ARGS });
    try {
        return await launchDevice(browser, options);
    } catch (error) {
        await browser.close();
        throw error;
    }
}

export type IsolatedDevices = {
    browser: Browser;
    seeker: RenderedDevice;
    hider: RenderedDevice;
    close(): Promise<void>;
};

/**
 * Reusable pair of isolated Seeker and Hider devices. By default they share
 * one browser process but have separate contexts/local state, geolocation and
 * handoff/clipboard controls.
 */
export async function launchIsolatedDevices(options: {
    browser?: Browser;
    seeker?: LaunchOptions;
    hider?: LaunchOptions;
} = {}): Promise<IsolatedDevices> {
    const ownsBrowser = options.browser === undefined;
    const browser = options.browser ?? await chromium.launch({ args: BROWSER_ARGS });
    let seeker: RenderedDevice | null = null;
    try {
        seeker = await launchDevice(browser, options.seeker);
        const hider = await launchDevice(browser, options.hider);
        return {
            browser,
            seeker,
            hider,
            async close() {
                await Promise.allSettled([
                    seeker?.context.close(),
                    hider.context.close(),
                ]);
                if (ownsBrowser) await browser.close();
            },
        };
    } catch (error) {
        if (seeker) await seeker.context.close();
        if (ownsBrowser) await browser.close();
        throw error;
    }
}
