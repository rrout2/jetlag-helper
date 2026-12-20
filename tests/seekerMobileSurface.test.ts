import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";

import { emitGeolocation } from "./exchangeHarness.ts";
import { SAVE_DELAY_MS, launchPage } from "./thermometerHost.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };
const PENDING_REFERENCE = "11111111-1111-4111-8111-111111111111";
const PHONE_SIZES = [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 390, height: 844 },
];
const PANEL = '[data-testid="clue-panel-body"]';

async function advance(page: Page) {
    await page.clock.fastForward(SAVE_DELAY_MS);
}

type StepLayout = {
    viewport: { width: number; height: number };
    sheet: { left: number; top: number; right: number; bottom: number; height: number };
    body: { clientHeight: number; scrollHeight: number; overflowY: string } | null;
    clipped: string[];
    documentWidth: number;
    navVisible: boolean;
    remainingVisible: boolean;
    pendingVisible: boolean;
};

async function stepLayout(page: Page, rootTestId: string): Promise<StepLayout> {
    return page.evaluate((rootId) => {
        const sheet = document.querySelector('[data-testid="clue-panel-body"]');
        const root = document.querySelector(`[data-testid="${rootId}"]`);
        if (!sheet || !root) throw new Error(`Missing sheet or ${rootId}`);
        const sheetRect = sheet.getBoundingClientRect();
        const body = root.parentElement;
        const clipped: string[] = [];
        for (const element of root.querySelectorAll("*")) {
            if (element.getAttribute("aria-hidden") === "true") continue;
            const rect = element.getBoundingClientRect();
            if (rect.width <= 1 && rect.height <= 1) continue;
            if (
                rect.left < sheetRect.left - 1 ||
                rect.right > sheetRect.right + 1 ||
                rect.top < sheetRect.top - 1 ||
                rect.bottom > sheetRect.bottom + 1
            ) {
                clipped.push(
                    element.getAttribute("data-testid") ??
                        `${element.tagName}:${(element.textContent ?? "").trim().slice(0, 24)}`
                );
            }
        }
        const visible = (selector: string) => {
            const element = document.querySelector(selector);
            if (!element) return false;
            const rect = element.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
        };
        return {
            viewport: { width: innerWidth, height: innerHeight },
            sheet: {
                left: sheetRect.left,
                top: sheetRect.top,
                right: sheetRect.right,
                bottom: sheetRect.bottom,
                height: sheetRect.height,
            },
            body: body
                ? {
                      clientHeight: body.clientHeight,
                      scrollHeight: body.scrollHeight,
                      overflowY: getComputedStyle(body).overflowY,
                  }
                : null,
            clipped,
            documentWidth: document.documentElement.scrollWidth,
            navVisible: visible('[data-testid="nav-clues"]'),
            remainingVisible: visible('[data-testid="remaining-percent"]'),
            pendingVisible: visible('[data-testid="pending-indicator"]'),
        };
    }, rootTestId);
}

async function assertStepFits(page: Page, rootTestId: string, label: string) {
    const layout = await stepLayout(page, rootTestId);
    assert.ok(layout.sheet.top >= layout.viewport.height * 0.25 - 1, `${label}: map stays visible above the sheet`);
    assert.ok(layout.sheet.bottom <= layout.viewport.height, `${label}: sheet stays on screen`);
    assert.ok(layout.body, `${label}: step body is present`);
    assert.ok(
        layout.body!.scrollHeight <= layout.body!.clientHeight + 1,
        `${label}: step does not scroll vertically (${layout.body!.scrollHeight} > ${layout.body!.clientHeight})`
    );
    assert.deepEqual(layout.clipped, [], `${label}: no step content is clipped`);
    assert.equal(layout.documentWidth <= layout.viewport.width, true, `${label}: no horizontal scroll`);
    assert.equal(layout.navVisible, false, `${label}: idle nav is hidden while asking`);
    assert.equal(layout.remainingVisible, false, `${label}: remaining/Fit is hidden while asking`);
    assert.equal(layout.pendingVisible, false, `${label}: duplicate pending badge is hidden while asking`);
}

async function idleDockLayout(page: Page) {
    return page.evaluate(() => {
        const nav = document.querySelector('nav[aria-label="Seeker map"]');
        const dock = nav?.parentElement;
        const remaining = document.querySelector('[data-testid="remaining-percent"]');
        if (!nav || !dock || !remaining) throw new Error("Missing mobile dock");
        const dockRect = dock.getBoundingClientRect();
        const rects = Array.from(
            dock.querySelectorAll<HTMLElement>('button, [data-testid="remaining-percent"]')
        )
            .filter((element) => element.getBoundingClientRect().width > 0)
            .map((element) => {
                const rect = element.getBoundingClientRect();
                const hit = document.elementFromPoint(
                    rect.left + rect.width / 2,
                    rect.top + rect.height / 2
                );
                return {
                    id: element.getAttribute("data-testid"),
                    inside: dock.contains(element),
                    reachable: Boolean(hit && (hit === element || element.contains(hit))),
                    rect: {
                        left: rect.left,
                        top: rect.top,
                        right: rect.right,
                        bottom: rect.bottom,
                    },
                };
            });
        const overlaps: string[] = [];
        for (const a of rects) {
            for (const b of rects) {
                if (a.id >= b.id) continue;
                if (
                    a.rect.left < b.rect.right &&
                    a.rect.right > b.rect.left &&
                    a.rect.top < b.rect.bottom &&
                    a.rect.bottom > b.rect.top
                ) {
                    overlaps.push(`${a.id}+${b.id}`);
                }
            }
        }
        return {
            dock: {
                left: dockRect.left,
                top: dockRect.top,
                right: dockRect.right,
                bottom: dockRect.bottom,
            },
            rects,
            overlaps,
            viewport: { width: innerWidth, height: innerHeight },
        };
    });
}

async function closePanel(page: Page) {
    await page.getByTestId("clue-panel-close").click();
    await page.locator(PANEL).waitFor({ state: "detached" });
}

async function discardDraftAndClose(page: Page, testId: string) {
    await page.getByTestId(testId).click();
    await page.locator(PANEL).waitFor({ state: "detached" });
}

async function seedPendingGame(page: Page) {
    const question = { kind: "radar" as const, center: CENTER, radiusMiles: 1 };
    await page.context().addInitScript((state) => {
        if (sessionStorage.getItem("__mobile-surface-seeded")) return;
        localStorage.setItem("jetlag-helper-state", JSON.stringify(state));
        sessionStorage.setItem("__mobile-surface-seeded", "1");
    }, {
        version: 2,
        clues: [],
        pendingQuestions: [{
            id: PENDING_REFERENCE,
            askedAt: "2026-01-01T00:00:00.000Z",
            question,
            finalized: { reference: PENDING_REFERENCE, question },
        }],
    });
    await page.reload();
    await page.locator(".mapboxgl-canvas").waitFor();
    await advance(page);
}

test("phone idle map consolidates Clues, Ask, Layers and remaining Fit into one reachable dock", { timeout: 45_000 }, async () => {
    for (const viewport of PHONE_SIZES) {
        const device = await launchPage({
            viewport,
            geolocation: { mode: "fixed", point: CENTER },
        });
        const page = device.page;
        try {
            await advance(page);
            const layout = await idleDockLayout(page);
            for (const id of [
                "nav-clues",
                "nav-ask",
                "nav-layers",
                "remaining-percent",
            ]) {
                const control = layout.rects.find((entry) => entry.id === id);
                assert.ok(control, `${viewport.width}px: ${id} is in the dock`);
                assert.equal(control!.inside, true, `${viewport.width}px: ${id} shares the dock surface`);
                assert.equal(control!.reachable, true, `${viewport.width}px: ${id} is tappable`);
                assert.ok(control!.rect.left >= layout.dock.left - 1);
                assert.ok(control!.rect.right <= layout.dock.right + 1);
                assert.ok(control!.rect.top >= layout.dock.top - 1);
                assert.ok(control!.rect.bottom <= layout.dock.bottom + 1);
            }
            assert.deepEqual(layout.overlaps, [], `${viewport.width}px: dock controls do not overlap`);
            assert.ok(layout.dock.left >= 0 && layout.dock.right <= viewport.width);
            assert.ok(layout.dock.top >= 0 && layout.dock.bottom <= viewport.height);
        } finally {
            await device.context.close();
            await device.browser.close();
        }
    }
});

test("every Seeker Ask step fits each phone size without scrolling or clipping", { timeout: 120_000 }, async () => {
    for (const viewport of PHONE_SIZES) {
        const device = await launchPage({
            viewport,
            geolocation: { mode: "fixed", point: CENTER },
        });
        const page = device.page;
        const size = `${viewport.width}x${viewport.height}`;
        try {
            await advance(page);
            await page.getByTestId("ask-hint-dismiss").click();
            await page.getByTestId("nav-ask").click();
            await page.getByTestId("ask-panel").waitFor();
            await assertStepFits(page, "ask-panel", `${size} ask picker`);

            // Radar: radius, origin, preview, action, sharing, manual answer and confirm.
            await page.getByTestId("ask-radar").click();
            await page.locator('[data-testid="radar-form"][data-guided-step="radius"]').waitFor();
            await assertStepFits(page, "radar-form", `${size} radar radius`);
            await page.getByTestId("radar-radius-continue").click();
            await page.locator('[data-testid="radar-form"][data-guided-step="origin"]').waitFor();
            await assertStepFits(page, "radar-form", `${size} radar origin`);
            await page.waitForFunction(() =>
                Boolean(document.querySelector('[data-testid="radar-confirm-center"]:not([disabled])'))
            );
            await page.getByTestId("radar-confirm-center").click();
            await page.locator('[data-testid="radar-form"][data-guided-step="preview"]').waitFor();
            await assertStepFits(page, "radar-form", `${size} radar preview`);
            await page.getByTestId("guided-preview-continue").click();
            await assertStepFits(page, "guided-actions", `${size} radar actions`);
            await page.getByTestId("guided-open-share").click();
            await assertStepFits(page, "guided-share", `${size} radar share`);
            await page.getByRole("button", { name: "Back to Action", exact: true }).click();
            await page.getByTestId("record-manually").click();
            await assertStepFits(page, "guided-manual", `${size} radar manual`);
            await page.getByTestId("guided-manual-keep").click();
            await assertStepFits(page, "guided-confirm", `${size} radar confirm`);
            await closePanel(page);
            await page.getByTestId("nav-ask").click();
            await page.getByTestId("draft-banner").waitFor();
            await assertStepFits(page, "ask-panel", `${size} ask picker with saved draft`);
            await page.getByTestId("draft-discard").click();
            await advance(page);

            // Matching: paged categories on short phones, selection and preview.
            await page.getByTestId("ask-matching").click();
            await page.locator('[data-testid="matching-panel"][data-guided-step="category"]').waitFor();
            await assertStepFits(page, "matching-panel", `${size} matching category`);
            await page.locator('[data-testid="matching-category"]').first().click();
            await page.locator('[data-testid="matching-panel"][data-guided-step="selection"]').waitFor();
            await assertStepFits(page, "matching-panel", `${size} matching selection`);
            await page.waitForFunction(() =>
                Boolean(document.querySelector('[data-testid="matching-confirm-selection"]:not([disabled])'))
            );
            await page.getByTestId("matching-confirm-selection").click();
            await page.locator('[data-testid="matching-panel"][data-guided-step="preview"]').waitFor();
            await assertStepFits(page, "matching-panel", `${size} matching preview`);
            await page.getByTestId("guided-preview-continue").click();
            await assertStepFits(page, "guided-actions", `${size} matching actions`);
            await discardDraftAndClose(page, "matching-discard-draft");

            // Thermometer: distance, start, finish and preview.
            await page.getByTestId("nav-ask").click();
            await page.getByTestId("ask-thermometer").click();
            await page.locator('[data-testid="thermometer-panel"][data-guided-step="distance"]').waitFor();
            await assertStepFits(page, "thermometer-panel", `${size} thermometer distance`);
            await page.locator('[data-testid="thermometer-target"][data-target-miles="0.5"]').click();
            await page.locator('[data-testid="thermometer-panel"][data-guided-step="start"]').waitFor();
            await assertStepFits(page, "thermometer-panel", `${size} thermometer start`);
            await page.waitForFunction(() =>
                Boolean(document.querySelector('[data-testid="thermometer-confirm-start"]:not([disabled])'))
            );
            await page.getByTestId("thermometer-confirm-start").click();
            await page.locator('[data-testid="thermometer-panel"][data-guided-step="finish"]').waitFor();
            await assertStepFits(page, "thermometer-panel", `${size} thermometer finish`);
            await page.getByTestId("thermometer-place-finish").click();
            await page.getByTestId("thermometer-crosshair").waitFor();
            await page.mouse.move(viewport.width / 2, 170);
            await page.mouse.down();
            await page.mouse.move(viewport.width / 2 + 45, 220, { steps: 6 });
            await page.mouse.up();
            await advance(page);
            await page.getByTestId("thermometer-confirm-crosshair").click();
            await page.locator('[data-testid="thermometer-panel"][data-guided-step="preview"]').waitFor();
            await assertStepFits(page, "thermometer-panel", `${size} thermometer preview`);
            await discardDraftAndClose(page, "thermometer-discard-draft");
        } finally {
            await device.context.close();
            await device.browser.close();
        }
    }
});

test("awaiting-answer steps fit without the duplicate pending badge or idle controls", { timeout: 60_000 }, async () => {
    for (const viewport of PHONE_SIZES) {
        const device = await launchPage({
            viewport,
            geolocation: { mode: "fixed", point: CENTER },
        });
        const page = device.page;
        const size = `${viewport.width}x${viewport.height}`;
        try {
            await seedPendingGame(page);
            assert.equal(await page.getByTestId("pending-indicator").isVisible(), true);
            await page.getByTestId("pending-indicator").click();
            await page.locator(`${PANEL}[data-panel-view="clues"]`).waitFor();
            await page.getByTestId("pending-open").first().click();
            await page.locator(`${PANEL}[data-panel-view="pending"]`).waitFor();
            await assertStepFits(page, "pending-panel", `${size} awaiting answer`);
            await page.getByTestId("pending-enter-answer").click();
            await assertStepFits(page, "pending-panel", `${size} answer entry`);
            await page.getByTestId("pending-answer-keep").click();
            await assertStepFits(page, "pending-panel", `${size} answer impact`);
        } finally {
            await device.context.close();
            await device.browser.close();
        }
    }
});

test("live-walk finish and confirmed preview steps fit a 320px phone", { timeout: 45_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 320, height: 568 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);
        await page.getByTestId("nav-ask").click();
        await page.getByTestId("ask-thermometer").click();
        await page.locator('[data-testid="thermometer-panel"][data-guided-step="distance"]').waitFor();
        await page.locator('[data-testid="thermometer-target"][data-target-miles="0.5"]').click();
        await page.waitForFunction(() =>
            Boolean(document.querySelector('[data-testid="thermometer-start-walk"]:not([disabled])'))
        );
        await page.getByTestId("thermometer-start-walk").click();
        await page.locator('[data-testid="thermometer-panel"][data-guided-step="finish"]').waitFor();
        await advance(page);
        await assertStepFits(page, "thermometer-panel", "320x568 live walk finish");
        await emitGeolocation(page, { latitude: 37.783, longitude: -122.4194 });
        await page.waitForFunction(() =>
            Boolean(document.querySelector('[data-testid="thermometer-target-reached"]'))
        );
        await page.waitForFunction(() =>
            Boolean(document.querySelector('[data-testid="thermometer-confirm-finish"]:not([disabled])'))
        );
        await page.getByTestId("thermometer-confirm-finish").click();
        await page.locator('[data-testid="thermometer-panel"][data-guided-step="preview"]').waitFor();
        await assertStepFits(page, "thermometer-panel", "320x568 live walk confirmed preview");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("the phone question arrow collapses to the map and one tap reopens the exact step with inputs", { timeout: 45_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 320, height: 568 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);
        await page.getByTestId("nav-ask").click();
        await page.getByTestId("ask-radar").click();
        await page.locator('[data-testid="radar-form"][data-guided-step="radius"]').waitFor();
        await page.getByTestId("radar-radius").fill("2.5");
        assert.equal(await page.getByTestId("seeker-panel-back").count(), 0);
        await page.getByTestId("seeker-panel-collapse").click();
        await page.locator(`${PANEL}[data-collapsed="true"]`).waitFor();
        assert.equal(await page.getByTestId("draft-banner").count(), 0);
        assert.equal(await page.getByTestId("draft-resume").count(), 0);
        assert.equal(await page.getByTestId("nav-ask").isVisible(), false);
        await page.getByTestId("seeker-panel-reopen").click();
        await page.locator(`${PANEL}[data-collapsed="false"]`).waitFor();
        await page
            .locator('[data-testid="radar-form"][data-guided-step="radius"]')
            .waitFor();
        assert.equal(await page.getByTestId("radar-radius").inputValue(), "2.5");
        assert.equal(await page.locator(`${PANEL}[data-panel-view="radar"]`).count(), 1);
        assert.equal(await page.getByTestId("nav-ask").isVisible(), false);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("short phone Matching categories page through all choices and keep search", { timeout: 45_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 320, height: 568 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);
        await page.getByTestId("nav-ask").click();
        await page.getByTestId("ask-matching").click();
        await page.locator('[data-testid="matching-panel"][data-guided-step="category"]').waitFor();
        assert.equal(await page.getByTestId("matching-category").count(), 2);
        assert.equal(await page.getByTestId("matching-category-page").innerText(), "1 / 5");
        await page.getByTestId("matching-category-next").click();
        assert.equal(await page.getByTestId("matching-category-page").innerText(), "2 / 5");
        await page.getByTestId("matching-category-search").fill("farmers markets");
        assert.equal(await page.getByTestId("matching-category").count(), 1);
        assert.equal(await page.getByTestId("matching-category-pager").count(), 0);
        assert.equal(
            await page.getByTestId("matching-category").innerText(),
            "Farmers Markets"
        );
        await page.getByTestId("matching-category-search-clear").click();
        assert.equal(await page.getByTestId("matching-category-page").innerText(), "1 / 5");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
