import assert from "node:assert/strict";
import test from "node:test";

import { advance } from "./seekerRenderedHelpers.ts";
import { launchPage } from "./thermometerHost.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };
const STATE_KEY = "jetlag-helper-state";
const SHEET = '[data-testid="clue-panel-body"]';

const RADAR_CLUE = {
    id: "radar-original",
    kind: "radar" as const,
    label: "Radar",
    answer: "keep" as const,
    enabled: true,
    center: { longitude: -122.43, latitude: 37.76 },
    radiusMiles: 2.5,
    answeredAt: "2026-01-01T00:01:00.000Z",
};

async function storedClues(page: import("playwright-core").Page) {
    return page.evaluate((key) => {
        const raw = localStorage.getItem(key);
        return raw
            ? (JSON.parse(raw) as {
                  clues: Array<{
                      id: string;
                      answer: string;
                      radiusMiles?: number;
                      answeredAt?: string;
                  }>;
              }).clues
            : [];
    }, STATE_KEY);
}

test("phone Edit center opens a usable origin re-pin with radius preserved", { timeout: 60_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 390, height: 844 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await page.context().addInitScript(
            ({ stateKey, clue }) => {
                if (sessionStorage.getItem("__radar-edit-seeded")) return;
                localStorage.setItem(
                    stateKey,
                    JSON.stringify({
                        version: 2,
                        clues: [clue],
                        pendingQuestions: [],
                    })
                );
                sessionStorage.setItem("__radar-edit-seeded", "1");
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
        await row.getByTestId("clue-expand").click();
        await page.getByTestId("clue-details").waitFor();
        await row.getByTestId("clue-edit-center").click();
        await advance(page);
        await page.locator(`${SHEET}[data-panel-view="radar"]`).waitFor();

        const form = page.getByTestId("radar-form");
        assert.equal(
            await form.getAttribute("data-guided-step"),
            "origin",
            "Edit center opens on the recorded center rather than a disabled radius step"
        );
        assert.match(
            await page.getByTestId("radar-center-status").innerText(),
            /37\.76000, -122\.43000/
        );
        assert.match(
            await page.getByTestId("radar-directions").innerText(),
            /Confirm or re-pin the recorded center/
        );
        const pick = page.getByTestId("radar-pick-map");
        assert.equal(await pick.isEnabled(), true);
        assert.equal(await pick.getAttribute("aria-pressed"), "false");
        assert.equal(await page.getByTestId("radar-confirm-center").isEnabled(), true);
        assert.equal(await page.getByTestId("radar-cancel").isEnabled(), true);

        assert.equal(
            await page.locator('[data-testid="seeker-panel-collapse"]').count(),
            1,
            "collapse remains separate from Close during a Radar edit"
        );
        assert.equal(await page.getByTestId("clue-panel-close").isVisible(), true);
        await page.getByRole("button", { name: "Edit Radius" }).click();
        await page.locator('[data-testid="radar-form"][data-guided-step="radius"]').waitFor();
        assert.equal(await page.getByTestId("radar-radius").inputValue(), "2.5");
        assert.equal(await page.getByTestId("radar-radius-continue").isEnabled(), true);
        await page.getByTestId("radar-radius-continue").click();
        await page.locator('[data-testid="radar-form"][data-guided-step="origin"]').waitFor();
        await page.getByTestId("radar-confirm-center").click();
        await page.locator('[data-testid="radar-form"][data-guided-step="preview"]').waitFor();
        await page.getByTestId("radar-save-edits").click();
        await advance(page);
        await page.locator(`${SHEET}[data-panel-view="clues"]`).waitFor();

        const clues = await storedClues(page);
        assert.equal(clues.length, 1);
        assert.equal(clues[0].id, RADAR_CLUE.id, "saving the edit keeps the clue id");
        assert.equal(clues[0].answer, RADAR_CLUE.answer, "saving the edit keeps the answer");
        assert.equal(clues[0].answeredAt, RADAR_CLUE.answeredAt, "the clue keeps its order");
        assert.equal(clues[0].radiusMiles, 2.5, "the recorded radius is preserved");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("closing a Radar edit keeps the original clue and cancels placement without confirming", { timeout: 60_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 390, height: 844 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await page.context().addInitScript(
            ({ stateKey, clue }) => {
                if (sessionStorage.getItem("__radar-edit-close-seeded")) return;
                localStorage.setItem(
                    stateKey,
                    JSON.stringify({
                        version: 2,
                        clues: [clue],
                        pendingQuestions: [],
                    })
                );
                sessionStorage.setItem("__radar-edit-close-seeded", "1");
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
        await row.getByTestId("clue-expand").click();
        await page.getByTestId("clue-details").waitFor();
        await row.getByTestId("clue-edit-center").click();
        await advance(page);
        await page.locator(`${SHEET}[data-panel-view="radar"]`).waitFor();
        await page
            .locator('[data-testid="radar-form"][data-guided-step="origin"]')
            .waitFor();
        assert.equal(await page.getByTestId("radar-crosshair").count(), 0);

        await page.getByTestId("clue-panel-close").click();
        await page.locator(SHEET).waitFor({ state: "detached" });
        assert.equal(await page.getByTestId("radar-crosshair").count(), 0);
        assert.deepEqual(
            await storedClues(page),
            [RADAR_CLUE],
            "closing the edit restores the original clue without recording a change"
        );

        await page.getByTestId("nav-clues").click();
        await advance(page);
        await page.getByTestId("clue-row").getByTestId("clue-expand").click();
        await page.getByTestId("clue-details").waitFor();
        await page.getByTestId("clue-row").getByTestId("clue-edit-center").click();
        await advance(page);
        await page.locator(`${SHEET}[data-panel-view="radar"]`).waitFor();
        await page
            .locator('[data-testid="radar-form"][data-guided-step="origin"]')
            .waitFor();
        await page.getByTestId("radar-pick-map").click();
        await page.getByTestId("radar-crosshair").waitFor();
        await page.getByTestId("radar-confirm-crosshair").waitFor();
        const collapse = page.getByTestId("seeker-panel-collapse");
        if ((await collapse.count()) > 0) {
            await collapse.click();
            await page.locator(`${SHEET}[data-collapsed="false"]`).waitFor();
            assert.equal(
                await page.getByTestId("placement-bar").isVisible(),
                true,
                "active placement cannot be collapsed"
            );
        }
        await page.getByTestId("clue-panel-close").click();
        await page.locator(SHEET).waitFor({ state: "detached" });
        assert.equal(await page.getByTestId("radar-crosshair").count(), 0);
        assert.equal(await page.getByTestId("placement-bar").count(), 0);
        assert.deepEqual(
            await storedClues(page),
            [RADAR_CLUE],
            "Close cancels active placement without confirming or saving a point"
        );
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
