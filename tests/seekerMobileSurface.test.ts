import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";

import { emitGeolocation, readExchange } from "./exchangeHarness.ts";
import { SAVE_DELAY_MS, launchPage } from "./thermometerHost.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };
const PENDING_REFERENCE = "11111111-1111-4111-8111-111111111111";
const PHONE_SIZES = [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 390, height: 844 },
];
const ASK_STEP_SIZES = [...PHONE_SIZES, { width: 844, height: 390 }];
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
    dockHidden: boolean;
    shellExitCount: number;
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
        const dock = document.querySelector("[data-asking]");
        const shellExitCount = ["clue-panel-close", "pending-panel-close"].filter((testId) =>
            visible(`[data-testid="${testId}"]`)
        ).length + Number(visible('[data-testid="nav-ask"][data-control="close"]'));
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
            dockHidden: !dock || getComputedStyle(dock).display === "none" || (
                Array.from(dock.children).every((child) => getComputedStyle(child).display === "none")
            ),
            shellExitCount,
        };
    }, rootTestId);
}

async function assertStepFits(page: Page, rootTestId: string, label: string) {
    const layout = await stepLayout(page, rootTestId);
    if (layout.viewport.width < 720) {
        assert.ok(layout.sheet.top >= layout.viewport.height * 0.25 - 1, `${label}: map stays visible above the sheet`);
    } else {
        assert.ok(
            layout.viewport.width - layout.sheet.right >= layout.viewport.width * 0.25 - 1,
            `${label}: map stays visible beside the rail`
        );
    }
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
    assert.equal(layout.dockHidden, true, `${label}: idle dock surface is hidden while asking`);
    assert.equal(layout.shellExitCount, 1, `${label}: exactly one shell exit control is visible`);
    return layout;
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
        const ask = document.querySelector<HTMLElement>('[data-testid="nav-ask"]');
        const askRect = ask?.getBoundingClientRect();
        const askHit = askRect && document.elementFromPoint(
            askRect.left + askRect.width / 2,
            askRect.top + askRect.height / 2
        );
        return {
            dock: {
                left: dockRect.left,
                top: dockRect.top,
                right: dockRect.right,
                bottom: dockRect.bottom,
            },
            rects,
            overlaps,
            ask: askRect ? {
                left: askRect.left, top: askRect.top, right: askRect.right, bottom: askRect.bottom,
                inside: dock.contains(ask),
                reachable: Boolean(askHit && (askHit === ask || ask.contains(askHit))),
            } : null,
            viewport: { width: innerWidth, height: innerHeight },
        };
    });
}

async function closePanel(page: Page) {
    const floating = page.locator('[data-testid="nav-ask"][data-control="close"]');
    if (await floating.isVisible()) await floating.click();
    else await page.getByTestId("clue-panel-close").click();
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

test("phone idle map keeps Clues and Fit in one dock with floating Ask", { timeout: 45_000 }, async () => {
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
            assert.ok(layout.ask, `${viewport.width}px: floating Ask is rendered`);
            assert.equal(layout.ask!.inside, false, `${viewport.width}px: floating Ask is outside the dock`);
            assert.equal(layout.ask!.reachable, true, `${viewport.width}px: floating Ask is tappable`);
            assert.equal(layout.ask!.right <= viewport.width, true, `${viewport.width}px: Ask stays on screen`);
            assert.equal(layout.ask!.bottom <= viewport.height, true, `${viewport.width}px: Ask stays on screen`);
            assert.deepEqual(layout.overlaps, [], `${viewport.width}px: dock controls do not overlap`);
            assert.ok(layout.dock.left >= 0 && layout.dock.right <= viewport.width);
            assert.ok(layout.dock.top >= 0 && layout.dock.bottom <= viewport.height);
        } finally {
            await device.context.close();
            await device.browser.close();
        }
    }
});

test("geometry-safe Ask morphs to the sole Close and returns focus on exit", { timeout: 30_000 }, async () => {
    const device = await launchPage({ viewport: { width: 390, height: 900 } });
    const page = device.page;
    try {
        await advance(page);
        await page.getByTestId("nav-ask").click();
        await page.getByTestId("ask-panel").waitFor();
        const key = page.getByTestId("nav-ask");
        assert.equal(await key.getAttribute("data-control"), "close");
        assert.equal(await key.getAttribute("aria-label"), "Close");
        assert.equal(await key.getAttribute("aria-expanded"), "true");
        assert.equal(await key.getAttribute("aria-controls"), "seeker-panel");
        assert.equal(await page.getByTestId("clue-panel-close").count(), 0);
        assert.equal(await page.locator('[data-testid="nav-ask"][data-control="close"]').count(), 1);
        await key.click();
        await page.locator(PANEL).waitFor({ state: "detached" });
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-testid")), "nav-ask");

        await page.getByTestId("nav-clues").click();
        await page.locator(`${PANEL}[data-panel-view="clues"]`).waitFor();
        assert.equal(await key.getAttribute("data-control"), "ask");
        assert.equal(await key.getAttribute("aria-expanded"), "false");
        assert.equal(await page.getByTestId("clue-panel-close").isVisible(), true);
        await key.click();
        await page.getByTestId("ask-panel").waitFor();
        assert.equal(await key.getAttribute("data-control"), "close");
        assert.equal(await page.getByTestId("clue-panel-close").count(), 0);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("shorter tall phone keeps the header exit when Close would crowd a compact step", { timeout: 30_000 }, async () => {
    const device = await launchPage({ viewport: { width: 390, height: 844 } });
    const page = device.page;
    try {
        await advance(page);
        await page.getByTestId("nav-ask").click();
        await page.getByTestId("ask-panel").waitFor();
        assert.equal(await page.locator('[data-testid="nav-ask"][data-control="close"]').isVisible(), true);
        await page.getByTestId("ask-matching").click();
        await page.locator('[data-testid="matching-panel"][data-guided-step="category"]').waitFor();
        assert.equal(await page.getByTestId("nav-ask").count(), 0);
        assert.equal(await page.getByTestId("clue-panel-close").isVisible(), true);
        await page.getByTestId("clue-panel-close").click();
        await page.locator(PANEL).waitFor({ state: "detached" });
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-testid")), "nav-ask");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

const MAP_CONTROL_SELECTORS = {
    geolocate: ".mapboxgl-ctrl-geolocate",
    settings: 'button[aria-label="Map settings"]',
    zoomIn: ".mapboxgl-ctrl-zoom-in",
    zoomOut: ".mapboxgl-ctrl-zoom-out",
    reset: ".mapboxgl-ctrl-compass",
} as const;

function mapControlGame() {
    return {
        version: 2,
        clues: [
            {
                id: "map-control-a",
                kind: "radar" as const,
                label: "Radar",
                answer: "exclude" as const,
                enabled: false,
                center: { longitude: -122.43, latitude: 37.76 },
                radiusMiles: 0.5,
                answeredAt: "2026-01-01T00:00:00.000Z",
            },
            {
                id: "map-control-b",
                kind: "radar" as const,
                label: "Radar",
                answer: "keep" as const,
                enabled: true,
                center: { longitude: -122.45, latitude: 37.78 },
                radiusMiles: 0.25,
                answeredAt: "2026-01-01T00:01:00.000Z",
            },
            {
                id: "map-control-c",
                kind: "radar" as const,
                label: "Radar",
                answer: "keep" as const,
                enabled: true,
                center: { longitude: -122.4, latitude: 37.73 },
                radiusMiles: 0.25,
                answeredAt: "2026-01-01T00:02:00.000Z",
            },
        ],
        pendingQuestions: [],
    };
}

async function seedMapControlGame(page: Page) {
    await page.context().addInitScript((state) => {
        if (sessionStorage.getItem("__map-controls-seeded")) return;
        localStorage.setItem("jetlag-helper-state", JSON.stringify(state));
        sessionStorage.setItem("__map-controls-seeded", "1");
    }, mapControlGame());
    await page.reload();
    await page.locator(".mapboxgl-canvas").waitFor();
    await advance(page);
}

async function waitForMapControls(page: Page) {
    await page.waitForFunction((selectors) => {
        return Object.values(selectors).every((selector) => {
            const element = document.querySelector(selector);
            if (!element) return false;
            const rect = element.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
        });
    }, MAP_CONTROL_SELECTORS);
}

async function waitForThermometerPreview(page: Page, label: string) {
    try {
        await page.locator('[data-testid="thermometer-panel"][data-guided-step="preview"]').waitFor();
    } catch (error) {
        const state = await page.evaluate(() => ({
            panel: document.querySelector('[data-testid="thermometer-panel"]')?.getAttribute("data-guided-step"),
            placing: document.querySelector('[data-testid="clue-panel-body"]')?.getAttribute("data-placing"),
            error: document.querySelector('[data-testid="thermometer-error"]')?.textContent,
            pointConfirmDisabled: (document.querySelector('[data-testid="thermometer-confirm-crosshair"]') as HTMLButtonElement | null)?.disabled,
        }));
        throw new Error(`${label}: thermometer preview did not open; ${JSON.stringify(state)}; ${String(error)}`);
    }
}

async function mapControlLayout(page: Page) {
    return page.evaluate((selectors) => {
        const sheet = document.querySelector('[data-testid="clue-panel-body"]');
        const sheetRect = sheet?.getBoundingClientRect() ?? null;
        const controls: Record<string, {
            left: number;
            top: number;
            right: number;
            bottom: number;
            width: number;
            height: number;
            reachable: boolean;
        }> = {};
        for (const [name, selector] of Object.entries(selectors)) {
            const element = document.querySelector<HTMLElement>(selector);
            if (!element) throw new Error(`Missing map control ${name}`);
            const rect = element.getBoundingClientRect();
            const hit = document.elementFromPoint(
                rect.left + rect.width / 2,
                rect.top + rect.height / 2
            );
            controls[name] = {
                left: rect.left,
                top: rect.top,
                right: rect.right,
                bottom: rect.bottom,
                width: rect.width,
                height: rect.height,
                reachable: Boolean(hit && (hit === element || element.contains(hit))),
            };
        }
        const overlaps: string[] = [];
        const entries = Object.entries(controls);
        for (let i = 0; i < entries.length; i += 1) {
            for (let j = i + 1; j < entries.length; j += 1) {
                const [nameA, a] = entries[i];
                const [nameB, b] = entries[j];
                if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) {
                    overlaps.push(`${nameA}+${nameB}`);
                }
            }
        }
        const sheetOverlaps: string[] = [];
        if (sheetRect) {
            for (const [name, rect] of entries) {
                if (
                    rect.left < sheetRect.right &&
                    rect.right > sheetRect.left &&
                    rect.top < sheetRect.bottom &&
                    rect.bottom > sheetRect.top
                ) {
                    sheetOverlaps.push(`${name}+sheet`);
                }
            }
        }
        return {
            viewport: { width: innerWidth, height: innerHeight },
            documentWidth: document.documentElement.scrollWidth,
            sheet: sheetRect
                ? {
                      left: sheetRect.left,
                      top: sheetRect.top,
                      right: sheetRect.right,
                      bottom: sheetRect.bottom,
                  }
                : null,
            controls,
            overlaps,
            sheetOverlaps,
        };
    }, MAP_CONTROL_SELECTORS);
}

function assertMapControlsClear(
    layout: Awaited<ReturnType<typeof mapControlLayout>>,
    label: string
) {
    assert.equal(layout.documentWidth <= layout.viewport.width, true, `${label}: no horizontal scroll`);
    if (layout.sheet) {
        assert.ok(
            layout.sheet.top >= layout.viewport.height * 0.25 - 1,
            `${label}: sheet keeps the map visible`
        );
    }
    for (const [name, control] of Object.entries(layout.controls)) {
        assert.ok(control.width >= 44 && control.height >= 44, `${label}: ${name} is a 44px target`);
        assert.equal(control.reachable, true, `${label}: ${name} is hit-testable`);
        assert.ok(
            control.left >= -1 &&
                control.top >= -1 &&
                control.right <= layout.viewport.width + 1 &&
                control.bottom <= layout.viewport.height + 1,
            `${label}: ${name} stays on screen`
        );
    }
    assert.deepEqual(layout.overlaps, [], `${label}: map controls do not overlap each other`);
    assert.deepEqual(layout.sheetOverlaps, [], `${label}: open sheet does not cover map controls`);
}

test("Clues and Settings keep map controls reachable and collapse restores the stack", { timeout: 120_000 }, async () => {
    for (const viewport of PHONE_SIZES) {
        for (const view of ["clues", "settings"] as const) {
            const device = await launchPage({
                viewport,
                geolocation: { mode: "fixed", point: CENTER },
            });
            const page = device.page;
            const label = `${viewport.width}x${viewport.height} ${view}`;
            try {
                await seedMapControlGame(page);
                await waitForMapControls(page);
                const initial = await mapControlLayout(page);
                assertMapControlsClear(initial, `${label} map`);

                await page.getByTestId(`nav-${view}`).click();
                await advance(page);
                await page.locator(`${PANEL}[data-panel-view="${view}"]`).waitFor();
                const expanded = await mapControlLayout(page);
                assertMapControlsClear(expanded, `${label} open`);
                for (const control of ["zoomIn", "reset"] as const) {
                    assert.equal(
                        expanded.controls[control].left < initial.controls[control].left - 1,
                        true,
                        `${label}: expanded sheet moves ${control} beside geolocate`
                    );
                }

                await page.getByTestId("seeker-panel-collapse").click();
                await page.locator(`${PANEL}[data-collapsed="true"]`).waitFor();
                const collapsed = await mapControlLayout(page);
                assertMapControlsClear(collapsed, `${label} collapsed`);
                for (const control of ["zoomIn", "reset"] as const) {
                    assert.ok(
                        Math.abs(collapsed.controls[control].left - initial.controls[control].left) <= 1 &&
                            Math.abs(collapsed.controls[control].top - initial.controls[control].top) <= 1,
                        `${label}: collapsing restores the default ${control} position`
                    );
                }
            } finally {
                await device.context.close();
                await device.browser.close();
            }
        }
    }
});

test("every Seeker Ask step fits each phone size without scrolling or clipping", { timeout: 120_000 }, async () => {
    for (const viewport of ASK_STEP_SIZES) {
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
            if (size === "390x844") {
                assert.equal(await page.locator('[data-testid="nav-ask"][data-control="close"]').isVisible(), true,
                    `${size}: picker retains floating Close`);
            }

            // Radar: radius, origin, preview, expanded impact and Share disclosure.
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
            await page.getByTestId("radar-preview-keep").click();
            await assertStepFits(page, "radar-form", `${size} radar preview expanded`);
            await page.getByTestId("guided-share-toggle").click();
            await assertStepFits(page, "radar-form", `${size} radar share open`);
            await page.getByTestId("guided-share-toggle").click();
            await page.getByTestId("radar-preview-exclude").click();
            await assertStepFits(page, "radar-form", `${size} radar preview excluded`);
            await closePanel(page);
            await page.getByTestId("nav-ask").click();
            await page.getByTestId("draft-banner").waitFor();
            await assertStepFits(page, "ask-panel", `${size} ask picker with saved draft`);
            await page.getByTestId("draft-discard").click();
            await advance(page);

            // Matching: paged categories on short phones, selection and preview.
            await page.getByTestId("ask-matching").click();
            await page.locator('[data-testid="matching-panel"][data-guided-step="category"]').waitFor();
            const matchingCategoryLayout = await assertStepFits(page, "matching-panel", `${size} matching category`);
            if (size === "844x390") {
                console.info("844x390 Matching category measurements", JSON.stringify({
                    bodyClientHeight: matchingCategoryLayout.body?.clientHeight,
                    contentScrollHeight: matchingCategoryLayout.body?.scrollHeight,
                    sheetHeight: matchingCategoryLayout.sheet.height,
                    sheetTop: matchingCategoryLayout.sheet.top,
                }));
            }
            await page.locator('[data-testid="matching-category"]').first().click();
            await page.locator('[data-testid="matching-panel"][data-guided-step="selection"]').waitFor();
            await assertStepFits(page, "matching-panel", `${size} matching selection`);
            await page.waitForFunction(() =>
                Boolean(document.querySelector('[data-testid="matching-confirm-selection"]:not([disabled])'))
            );
            await page.getByTestId("matching-confirm-selection").click();
            await page.locator('[data-testid="matching-panel"][data-guided-step="preview"]').waitFor();
            await assertStepFits(page, "matching-panel", `${size} matching preview`);
            await page.getByTestId("matching-preview-exclude").click();
            await assertStepFits(page, "matching-panel", `${size} matching preview expanded`);
            await page.getByTestId("guided-share-toggle").click();
            await assertStepFits(page, "matching-panel", `${size} matching share open`);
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
            if (viewport.width >= 720) {
                await page.mouse.click(viewport.width - 120, viewport.height / 2);
                await page.getByTestId("thermometer-confirm-finish-location").click();
            } else {
                await page.getByTestId("thermometer-crosshair").waitFor();
                const mapY = await page.evaluate(() => {
                    const sheetTop = document.querySelector('[data-testid="clue-panel-body"]')
                        ?.getBoundingClientRect().top ?? 180;
                    return Math.max(36, Math.min(100, sheetTop - 32));
                });
                await page.mouse.move(viewport.width / 2, mapY);
                await page.mouse.down();
                await page.mouse.move(viewport.width / 2 + 45, mapY + 50, { steps: 6 });
                await page.mouse.up();
                await advance(page);
                await page.getByTestId("thermometer-confirm-crosshair").click();
            }
            await waitForThermometerPreview(page, `${size} regular thermometer`);
            const thermometerPreviewLayout = await assertStepFits(page, "thermometer-panel", `${size} thermometer preview`);
            if (size === "844x390") {
                console.info("844x390 Thermometer preview measurements", JSON.stringify({
                    bodyClientHeight: thermometerPreviewLayout.body?.clientHeight,
                    contentScrollHeight: thermometerPreviewLayout.body?.scrollHeight,
                    sheetHeight: thermometerPreviewLayout.sheet.height,
                    sheetTop: thermometerPreviewLayout.sheet.top,
                }));
            }
            await page.getByTestId("thermometer-preview-keep").click();
            await assertStepFits(page, "thermometer-panel", `${size} thermometer preview expanded`);
            await page.getByTestId("guided-share-toggle").click();
            await assertStepFits(page, "thermometer-panel", `${size} thermometer share open`);
            await page.getByTestId("guided-share-toggle").click();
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
        await page.getByTestId("thermometer-preview-keep").click();
        await assertStepFits(page, "thermometer-panel", "320x568 live walk confirmed preview expanded");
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
        assert.equal(await page.getByTestId("clue-panel-close").isVisible(), true);
        assert.equal(await page.getByTestId("seeker-panel-collapse").isVisible(), true);
        assert.equal(await page.getByTestId("clue-panel-close").count(), 1);
        assert.notEqual(
            await page.getByTestId("clue-panel-close").getAttribute("aria-label"),
            await page.getByTestId("seeker-panel-collapse").getAttribute("aria-label"),
            "collapse and Close are distinct controls"
        );
        await page.getByTestId("seeker-panel-collapse").click();
        await page.locator(`${PANEL}[data-collapsed="true"]`).waitFor();
        assert.equal(await page.getByTestId("draft-banner").count(), 0);
        assert.equal(await page.getByTestId("draft-resume").count(), 0);
        assert.equal(await page.getByTestId("nav-ask").isVisible(), false);
        assert.equal(await page.getByTestId("seeker-panel-collapse").count(), 0);
        assert.equal(await page.getByTestId("seeker-panel-reopen").isVisible(), true);
        assert.equal(await page.getByTestId("clue-panel-close").isVisible(), true);
        assert.equal(
            await page.locator('[data-testid="clue-panel-close"], [data-testid="pending-panel-close"]').count(),
            1,
            "minimized Ask keeps exactly one shell exit control"
        );
        await page.getByTestId("seeker-panel-reopen").click();
        await page.locator(`${PANEL}[data-collapsed="false"]`).waitFor();
        await page
            .locator('[data-testid="radar-form"][data-guided-step="radius"]')
            .waitFor();
        assert.equal(await page.getByTestId("radar-radius").inputValue(), "2.5");
        assert.equal(await page.locator(`${PANEL}[data-panel-view="radar"]`).count(), 1);
        assert.equal(await page.getByTestId("nav-ask").isVisible(), false);

        const beforeClose = await page.evaluate(() => {
            const raw = localStorage.getItem("jetlag-helper-state");
            const saved = raw ? JSON.parse(raw) : null;
            return {
                clues: saved?.clues?.length ?? 0,
                pendingQuestions: saved?.pendingQuestions?.length ?? 0,
            };
        });
        await page.getByTestId("clue-panel-close").click();
        await page.locator(PANEL).waitFor({ state: "detached" });
        assert.equal(await page.getByTestId("nav-ask").isVisible(), true);
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-testid")), "nav-ask");
        const afterClose = await page.evaluate(() => {
            const raw = localStorage.getItem("jetlag-helper-state");
            const saved = raw ? JSON.parse(raw) : null;
            return {
                clues: saved?.clues?.length ?? 0,
                pendingQuestions: saved?.pendingQuestions?.length ?? 0,
            };
        });
        assert.deepEqual(afterClose, beforeClose, "Close records no clue or pending question");
        const exchange = await readExchange(page);
        assert.equal(exchange.handoff.calls.length, 0, "Close never shares");
        assert.equal(exchange.clipboard.calls.length, 0, "Close never copies or saves a share");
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

test("idle Ask has no dangling panel reference and Close uses paper and ink", { timeout: 30_000 }, async () => {
    const device = await launchPage({ viewport: { width: 390, height: 900 } });
    try {
        const { page } = device;
        const key = page.getByTestId("nav-ask");
        assert.equal(await key.getAttribute("aria-controls"), null);
        await key.click();
        await page.getByTestId("ask-panel").waitFor();
        const colors = await key.evaluate((element) => {
            const style = getComputedStyle(element);
            const root = getComputedStyle(document.documentElement);
            const probe = document.createElement("span");
            document.body.append(probe);
            probe.style.color = root.getPropertyValue("--f-paper");
            const paper = getComputedStyle(probe).color;
            probe.style.color = root.getPropertyValue("--f-ink");
            const ink = getComputedStyle(probe).color;
            probe.remove();
            return { background: style.backgroundColor, color: style.color, paper, ink };
        });
        assert.equal(colors.background, colors.paper);
        assert.equal(colors.color, colors.ink);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("closing Clues restores focus to the pending shortcut that opened it", { timeout: 30_000 }, async () => {
    const device = await launchPage({ viewport: { width: 390, height: 844 } });
    try {
        const { page } = device;
        await seedPendingGame(page);
        await page.getByTestId("pending-indicator").click();
        await page.locator(`${PANEL}[data-panel-view="clues"]`).waitFor();
        await page.getByTestId("clue-panel-close").click();
        await page.locator(PANEL).waitFor({ state: "detached" });
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-testid")), "pending-indicator");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("floating Close follows the sheet layout at geometry boundaries", { timeout: 60_000 }, async () => {
    for (const { width, height, floating } of [
        { width: 719, height: 843, floating: false },
        { width: 719, height: 844, floating: true },
        { width: 720, height: 499, floating: false },
        { width: 720, height: 500, floating: true },
    ]) {
        const device = await launchPage({ viewport: { width, height } });
        try {
            const { page } = device;
            await page.getByTestId("nav-ask").click();
            await page.getByTestId("ask-panel").waitFor();
            assert.equal(await page.locator('[data-testid="nav-ask"][data-control="close"]').count(), Number(floating), `${width}x${height}`);
            assert.equal(await page.getByTestId("clue-panel-close").count(), Number(!floating), `${width}x${height}`);
        } finally {
            await device.context.close();
            await device.browser.close();
        }
    }
});
