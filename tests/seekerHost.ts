import { host } from "@anomaly/tear/mbt";
import type { Browser, Page } from "playwright-core";

import type { SavedState } from "../src/utils/saveState";
import {
    MARKERS,
    POPUP,
    SAVE_DELAY_MS,
    launchPage,
    placeThermometerPair,
    setMapStatus,
} from "./thermometerHost";

export type SeekerAction =
    | {
          op: "addRadar";
          answer: "keep" | "exclude";
          radius: { preset: number } | { custom: string };
          at?: { x: number; y: number };
      }
    | { op: "openClues" }
    | { op: "toggleClue"; index: number }
    | { op: "removeClue"; index: number }
    | { op: "editRadarRadius"; index: number; miles: string }
    | {
          op: "editRadarCenter";
          index: number;
          at: { x: number; y: number };
          pan?: boolean;
      }
    | { op: "reload" }
    | { op: "matchingClue" }
    | { op: "thermometerClue" };

type ClueRow = {
    kind: string | null;
    answer: string | null;
    enabled: boolean;
    conflictCause: boolean;
};

export type SeekerSnapshot = {
    thermometers: number;
    clues: number;
    activeClues: number;
    ids: string[];
    labels: string[];
    kinds: string[];
    answers: string[];
    enabled: boolean[];
    centers: { longitude: number; latitude: number }[];
    radii: number[];
    conflict: boolean;
    panel: string | null;
    rows: ClueRow[];
    remainingOverlay: boolean;
    savedVersion: number | null;
};

const PANEL = '[data-testid="clue-panel-body"]';
const SOURCE_COLOR = { r: 0x16, g: 0x85, b: 0x79 };
const SOURCE_COLOR_TOLERANCE = 50;
const DEFAULT_RADAR_POINT = { x: 650, y: 140 };
const SECOND_RADAR_POINT = { x: 650, y: 500 };
const THIRD_RADAR_POINT = { x: 650, y: 300 };

async function panelView(page: Page): Promise<string | null> {
    return page.locator(PANEL).getAttribute("data-panel-view").catch(() => null);
}

async function openView(page: Page, view: "radar" | "clues") {
    if ((await panelView(page)) !== view) {
        await page.getByTestId(view === "radar" ? "clue-toolbar-radar" : "clue-toolbar-clues").click();
    }
    await page.locator(`${PANEL}[data-panel-view="${view}"]`).waitFor();
}

export async function openClues(page: Page) {
    await openView(page, "clues");
}

export async function closeCluePanel(page: Page) {
    if (await page.locator(PANEL).count()) {
        await page.getByTestId("clue-panel-close").click();
        await page.locator(PANEL).waitFor({ state: "detached" });
    }
}

async function addRadar(
    page: Page,
    action: Extract<SeekerAction, { op: "addRadar" }>
) {
    await openView(page, "radar");
    await page.getByTestId("radar-pick-map").click();
    await page.getByTestId("radar-directions").filter({ hasText: "Click the map" }).waitFor();
    const at = action.at ?? DEFAULT_RADAR_POINT;
    await page.mouse.click(at.x, at.y);
    await page.getByTestId("radar-directions").filter({ hasText: "Center pinned" }).waitFor();

    if ("preset" in action.radius) {
        await page
            .locator(`[data-testid="radar-radius-preset"][data-preset-miles="${action.radius.preset}"]`)
            .click();
    } else {
        await page.getByTestId("radar-radius").fill(action.radius.custom);
    }

    await page
        .getByTestId(action.answer === "keep" ? "radar-save-inside" : "radar-save-outside")
        .click();
    await page.locator(`${PANEL}[data-panel-view="clues"]`).waitFor();
}

async function toggleClue(page: Page, index: number) {
    await openClues(page);
    await page.getByTestId("clue-row").nth(index).getByTestId("clue-enabled").click();
}

async function removeClue(page: Page, index: number) {
    await openClues(page);
    await page.getByTestId("clue-row").nth(index).getByTestId("clue-remove").click();
}

async function editRadarRadius(page: Page, index: number, miles: string) {
    await openClues(page);
    const input = page.getByTestId("clue-row").nth(index).getByTestId("clue-radius");
    await input.fill(miles);
    await input.press("Tab");
}

async function editRadarCenter(
    page: Page,
    action: Extract<SeekerAction, { op: "editRadarCenter" }>
) {
    await openClues(page);
    await page
        .getByTestId("clue-row")
        .nth(action.index)
        .getByTestId("clue-edit-center")
        .click();
    await page.locator(`${PANEL}[data-panel-view="radar"]`).waitFor();
    await page.getByTestId("radar-directions").filter({ hasText: "Click the map" }).waitFor();

    if (action.pan) {
        await page.mouse.move(700, 320);
        await page.mouse.down();
        await page.mouse.move(600, 340, { steps: 8 });
        await page.mouse.up();
    }

    await page.mouse.click(action.at.x, action.at.y);
    await page.getByTestId("radar-save-edits").click();
    await page.locator(`${PANEL}[data-panel-view="clues"]`).waitFor();
}

async function matchingClue(page: Page) {
    await closeCluePanel(page);
    await setMapStatus(page, "Theaters");
    const markers = page.locator(MARKERS);
    await markers.first().waitFor();
    await markers.first().click();
    const popup = page.locator(POPUP);
    await popup.waitFor();
    await popup.getByRole("button", { name: "Eliminate", exact: true }).click();
    await popup.waitFor({ state: "hidden" });
}

async function thermometerClue(page: Page) {
    await closeCluePanel(page);
    // Matching markers would swallow the thermometer's map clicks.
    await setMapStatus(page, "None");
    const before = await placeThermometerPair(page);
    await page.locator(MARKERS).nth(before).click();
    const popup = page.locator(POPUP);
    await popup.waitFor();
    await popup.getByRole("button", { name: "Eliminate", exact: true }).click();
    await popup.waitFor({ state: "hidden" });
}

/**
 * The remaining-area source is only painted on the map canvas, so verify it
 * black-box: screenshot the canvas and look for its teal stroke color.
 */
async function canvasHasRemainingArea(page: Page): Promise<boolean> {
    const png = await page.locator(".mapboxgl-canvas").screenshot({ type: "png" });
    return page.evaluate(
        async ({ data, target, tolerance }) => {
            const image = new Image();
            image.src = `data:image/png;base64,${data}`;
            await image.decode();
            const canvas = document.createElement("canvas");
            canvas.width = image.width;
            canvas.height = image.height;
            const context = canvas.getContext("2d");
            if (!context) return false;
            context.drawImage(image, 0, 0);
            const { data: pixels } = context.getImageData(
                0,
                0,
                canvas.width,
                canvas.height
            );
            const toleranceSquared = tolerance * tolerance;
            for (let index = 0; index < pixels.length; index += 4) {
                const dr = pixels[index] - target.r;
                const dg = pixels[index + 1] - target.g;
                const db = pixels[index + 2] - target.b;
                if (
                    dr * dr + dg * dg + db * db <= toleranceSquared &&
                    pixels[index + 3] > 0
                ) {
                    return true;
                }
            }
            return false;
        },
        {
            data: png.toString("base64"),
            target: SOURCE_COLOR,
            tolerance: SOURCE_COLOR_TOLERANCE,
        }
    );
}

async function waitForRemainingOverlay(page: Page, expected: boolean) {
    const deadline = Date.now() + 5_000;
    let actual = !expected;
    while (Date.now() < deadline) {
        actual = await canvasHasRemainingArea(page);
        if (actual === expected) return actual;
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return actual;
}

export const seeker = host<
    { browser: Browser; page: Page },
    SeekerAction,
    null,
    SeekerSnapshot
>({
    open: launchPage,
    async act({ page }, action) {
        switch (action.op) {
            case "addRadar":
                await addRadar(page, action);
                break;
            case "openClues":
                await openClues(page);
                break;
            case "toggleClue":
                await toggleClue(page, action.index);
                break;
            case "removeClue":
                await removeClue(page, action.index);
                break;
            case "editRadarRadius":
                await editRadarRadius(page, action.index, action.miles);
                break;
            case "editRadarCenter":
                await editRadarCenter(page, action);
                break;
            case "reload": {
                await page.reload();
                await page.locator(".mapboxgl-canvas").waitFor();
                const savedClues = await page.evaluate(() => {
                    const raw = localStorage.getItem("jetlag-helper-state");
                    return raw ? (JSON.parse(raw) as SavedState).clues.length : 0;
                });
                await page
                    .getByTestId("clue-toolbar-clues")
                    .filter({ hasText: String(savedClues) })
                    .waitFor();
                break;
            }
            case "matchingClue":
                await matchingClue(page);
                break;
            case "thermometerClue":
                await thermometerClue(page);
                break;
        }
        await page.clock.fastForward(SAVE_DELAY_MS);
    },
    async observe({ page }) {
        const state = await page.evaluate(() => {
            const raw = localStorage.getItem("jetlag-helper-state");
            const saved = raw ? (JSON.parse(raw) as SavedState & { version: number }) : null;
            const rows = Array.from(document.querySelectorAll('[data-testid="clue-row"]')).map(
                (row) => ({
                    kind: row.getAttribute("data-clue-kind"),
                    answer:
                        row
                            .querySelector('[data-testid="clue-answer-toggle"]')
                            ?.textContent?.replace("↺", "")
                            .trim() ?? null,
                    enabled: row.getAttribute("data-enabled") === "true",
                    conflictCause: Boolean(
                        row.querySelector('[data-testid="clue-conflict-cause"]')
                    ),
                })
            );
            return {
                saved,
                rows,
                panel:
                    document
                        .querySelector('[data-testid="clue-panel-body"]')
                        ?.getAttribute("data-panel-view") ?? null,
                conflict: Boolean(document.querySelector('[data-testid="clue-conflict"]')),
            };
        });

        const clues = state.saved?.clues ?? [];
        const activeClues = clues.filter((clue) => clue.enabled).length;
        const overlayVisible = state.saved?.overlayVisible ?? true;
        const expectedOverlay = overlayVisible && activeClues > 0 && !state.conflict;
        return {
            thermometers: state.saved?.thermometerPairs.length ?? 0,
            clues: clues.length,
            activeClues,
            ids: clues.map((clue) => clue.id),
            labels: clues.map((clue) => clue.label),
            kinds: clues.map((clue) => clue.kind),
            answers: clues.map((clue) => clue.answer),
            enabled: clues.map((clue) => clue.enabled),
            centers: clues.flatMap((clue) =>
                clue.kind === "radar" ? [clue.center] : []
            ),
            radii: clues.flatMap((clue) =>
                clue.kind === "radar" ? [clue.radiusMiles] : []
            ),
            conflict: state.conflict,
            panel: state.panel,
            rows: state.rows,
            remainingOverlay: await waitForRemainingOverlay(page, expectedOverlay),
            savedVersion: state.saved?.version ?? null,
        };
    },
    close: ({ browser }) => browser.close(),
});

export { SECOND_RADAR_POINT, THIRD_RADAR_POINT };
