import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";

import { advance } from "./seekerRenderedHelpers.ts";
import { launchPage } from "./thermometerHost.ts";

const STATE_KEY = "jetlag-helper-state";
const MAP_SAMPLE_POINTS = [
    { x: 520, y: 120 },
    { x: 650, y: 180 },
] as const;

const RADAR_CLUE = {
    id: "radar-wide",
    kind: "radar" as const,
    label: "Radar",
    answer: "keep" as const,
    enabled: true,
    center: { longitude: -122.43, latitude: 37.76 },
    radiusMiles: 25,
    answeredAt: "2026-01-01T00:01:00.000Z",
};

async function samplePixels(page: Page): Promise<number[][]> {
    const screenshot = await page.screenshot();
    return page.evaluate(
        async ({ image, points }) => {
            const decoded = new Image();
            decoded.src = `data:image/png;base64,${image}`;
            await decoded.decode();
            const canvas = document.createElement("canvas");
            canvas.width = decoded.width;
            canvas.height = decoded.height;
            const context = canvas.getContext("2d");
            if (!context) throw new Error("2d canvas unavailable");
            context.drawImage(decoded, 0, 0);
            return points.map(({ x, y }) =>
                Array.from(context.getImageData(x, y, 1, 1).data)
            );
        },
        { image: screenshot.toString("base64"), points: MAP_SAMPLE_POINTS }
    );
}

test("expanding clue details highlights the clue without tinting the whole map", { timeout: 60_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 800, height: 600 },
        geolocation: { mode: "denied" },
    });
    const page = device.page;
    try {
        await page.context().addInitScript(
            ({ stateKey, clue }) => {
                if (sessionStorage.getItem("__inspected-tint-seeded")) return;
                localStorage.setItem(
                    stateKey,
                    JSON.stringify({
                        version: 2,
                        clues: [clue],
                        pendingQuestions: [],
                    })
                );
                sessionStorage.setItem("__inspected-tint-seeded", "1");
            },
            { stateKey: STATE_KEY, clue: RADAR_CLUE }
        );
        await page.reload();
        await page.locator(".mapboxgl-canvas").waitFor();
        await advance(page);

        await page.getByTestId("nav-clues").click();
        await advance(page);
        const row = page.getByTestId("clue-row");
        await row.waitFor();
        await page.waitForTimeout(300);
        const collapsedPixels = await samplePixels(page);

        await row.getByTestId("clue-expand").click();
        await page.getByTestId("clue-details").waitFor();
        await advance(page);
        await page.waitForTimeout(300);
        const expandedPixels = await samplePixels(page);

        assert.equal(
            await row.getAttribute("data-clue-id"),
            RADAR_CLUE.id,
            "Details still selects the clue for map inspection"
        );
        assert.equal(
            await page
                .locator("[data-inspected-clue]")
                .getAttribute("data-inspected-clue"),
            RADAR_CLUE.id,
            "expanded clue remains the inspected clue"
        );
        assert.deepEqual(
            expandedPixels,
            collapsedPixels,
            "expanding Details must not wash a highlight tint over the whole map"
        );
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
