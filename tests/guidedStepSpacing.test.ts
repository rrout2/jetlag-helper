import assert from "node:assert/strict";
import test from "node:test";

import { launchPage, SAVE_DELAY_MS } from "./thermometerHost.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };
const PHONE_SIZES = [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
];

test("phone guided prompt rows keep breathing room above the first action", { timeout: 60_000 }, async () => {
    for (const viewport of PHONE_SIZES) {
        const device = await launchPage({
            viewport,
            geolocation: { mode: "fixed", point: CENTER },
        });
        const page = device.page;
        const size = `${viewport.width}x${viewport.height}`;
        try {
            await page.clock.fastForward(SAVE_DELAY_MS);
            await page.getByTestId("ask-hint-dismiss").click();
            await page.getByTestId("nav-ask").click();
            await page.getByTestId("ask-radar").click();
            await page.locator('[data-testid="radar-form"][data-guided-step="radius"]').waitFor();
            await page.getByTestId("radar-radius-continue").click();
            await page.locator('[data-testid="radar-form"][data-guided-step="origin"]').waitFor();
            await page.waitForFunction(() =>
                Boolean(document.querySelector('[data-testid="radar-confirm-center"]:not([disabled])'))
            );
            await page.getByTestId("radar-confirm-center").click();
            await page.locator('[data-testid="radar-form"][data-guided-step="preview"]').waitFor();
            await page.getByTestId("guided-finalize-radar").waitFor();

            const layout = await page.evaluate(() => {
                const guide = document.querySelector<HTMLElement>(
                    '[data-testid="radar-form"] > div:first-child'
                )?.getBoundingClientRect();
                const surface = document.querySelector<HTMLElement>(
                    '[data-testid="guided-finalize-radar"]'
                )?.getBoundingClientRect();
                const root = document.querySelector<HTMLElement>(
                    '[data-testid="radar-form"]'
                );
                const body = root?.parentElement;
                if (!guide || !surface || !body) {
                    throw new Error("Missing guided preview layout");
                }
                return {
                    gap: surface.top - guide.bottom,
                    overflow: body.scrollHeight - body.clientHeight,
                };
            });
            assert.ok(
                Math.abs(layout.gap - 8) <= 0.5,
                `${size}: prompt row and preview surface keep an 8px gap (got ${layout.gap.toFixed(2)}px)`
            );
            assert.ok(
                layout.overflow <= 1,
                `${size}: guided preview stays inside the sheet (${layout.overflow}px overflow)`
            );
        } finally {
            await device.context.close();
            await device.browser.close();
        }
    }
});
