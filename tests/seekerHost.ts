import { host } from "@anomaly/tear/mbt";
import type { Browser, Page } from "playwright-core";

import type { SavedState } from "../src/utils/saveState";
import { MapStatus } from "../src/consts/mapLayers";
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
    | { op: "pinOnPhone" }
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
    | { op: "toggleRemainingOverlay" }
    | { op: "fitRemaining" }
    | { op: "setOverlayVisible"; visible: boolean }
    | { op: "rapidChangesThenReload"; index: number }
    | { op: "matchingClue" }
    | { op: "districtClue" }
    | { op: "thermometerClue" }
    | { op: "noop" }
    | { op: "dismissAskHint" }
    | { op: "openAsk" }
    | { op: "openLayers" }
    | { op: "askRadar" }
    | { op: "askMatching" }
    | { op: "askThermometer" }
    | { op: "panelBack" }
    | { op: "collapsePanel" }
    | { op: "reopenPanel" }
    | { op: "askMatchingClue" }
    | { op: "askThermometerClue" }
    | { op: "toggleLayersOverlay" }
    | { op: "toggleLandmark"; category: number }
    | { op: "toggleClueBoundaries" }
    | { op: "clearLandmarks" }
    | { op: "askMatchingCategory"; category: number }
    | { op: "answerLandmark"; category: number }
    | { op: "phoneNav" }
    | { op: "phonePickRadar" }
    | { op: "pickRadarAt"; at?: { x: number; y: number } }
    | { op: "dragPanel"; dy: number }
    | { op: "openSettings" }
    | { op: "setDarkMode"; dark: boolean }
    | { op: "setMapStyle"; status: string }
    | { op: "startNewGame" }
    | { op: "viewArchive"; index: number }
    | { op: "restoreArchive"; index: number }
    | { op: "deleteArchive"; index: number }
    | { op: "clearLocalData" };

type ClueRow = {
    kind: string | null;
    answer: string | null;
    enabled: boolean;
    conflictCause: boolean;
};

type ArchiveRow = {
    clueCount: number | null;
    remaining: string | null;
    date: string | null;
    details: string | null;
};

type GameArchiveSnapshot = { clueCount: number; remainingFraction: number | null };

export type SeekerSnapshot = {
    thermometers: number;
    clues: number;
    activeClues: number;
    ids: string[];
    labels: string[];
    kinds: string[];
    answers: string[];
    enabled: boolean[];
    answeredAt: (string | undefined)[];
    centers: { longitude: number; latitude: number }[];
    radii: number[];
    conflict: boolean;
    panel: string | null;
    rows: ClueRow[];
    remainingOverlay: boolean;
    remainingText: string | null;
    remainingFitEnabled: boolean;
    view: { longitude: number; latitude: number; zoom?: number } | null;
    overlayVisible: boolean;
    isDarkMode: boolean;
    savedVersion: number | null;
    /** Map-first navigation state. */
    askHint: boolean;
    hintDismissed: boolean;
    canGoBack: boolean;
    panelCollapsed: boolean;
    panelRect: { left: number; top: number; right: number; bottom: number } | null;
    viewport: { width: number; height: number };
    nav: { reachable: boolean; lowerHalf: boolean; labels: string[] };
    /** The pending radar center pin is on screen and clear of the open panel. */
    pinVisible: boolean;
    controls: { ask: boolean; radar: boolean; matching: boolean; thermometer: boolean; layers: boolean };
    mapStatus: number | null;
    /** Settings and local game management. */
    settingsOpen: boolean;
    settingsGroups: { appearance: boolean; game: boolean; data: boolean };
    archives: ArchiveRow[];
    savedArchives: { clueCount: number; remainingFraction: number | null }[];
    /** Saved landmark layer choices. Temporary question layers never appear here. */
    landmarkLayers: number[];
    clueBoundariesVisible: boolean;
    /** Landmark layers currently painted on the map, including a temporary question layer. */
    visibleLayers: number[];
    clueBoundariesDrawn: boolean;
    markerColors: { layer: number; color: string }[];
};

const PANEL = '[data-testid="clue-panel-body"]';
const SOURCE_COLOR = { r: 0x16, g: 0x85, b: 0x79 };
const SOURCE_COLOR_TOLERANCE = 50;
const DEFAULT_RADAR_POINT = { x: 650, y: 140 };
const SECOND_RADAR_POINT = { x: 650, y: 500 };
const THIRD_RADAR_POINT = { x: 650, y: 300 };

async function panelView(page: Page): Promise<string | null> {
    return page.evaluate((selector) =>
        document.querySelector(selector)?.getAttribute("data-panel-view") ?? null, PANEL);
}

async function openView(page: Page, view: "radar" | "clues") {
    if ((await panelView(page)) !== view) {
        if (view === "clues") {
            await page.getByTestId("nav-clues").click();
        } else {
            if ((await panelView(page)) !== "ask") await page.getByTestId("nav-ask").click();
            await page.getByTestId("ask-radar").click();
        }
    }
    await page.locator(`${PANEL}[data-panel-view="${view}"]`).waitFor();
}

async function openAsk(page: Page) {
    if ((await panelView(page)) !== "ask") await page.getByTestId("nav-ask").click();
    await page.locator(`${PANEL}[data-panel-view="ask"]`).waitFor();
}

async function openViewNamed(page: Page, view: "ask" | "matching" | "thermometer") {
    if (view === "ask") {
        await openAsk(page);
        return;
    }
    await openAsk(page);
    await page.getByTestId(`ask-${view}`).click();
    await page.locator(`${PANEL}[data-panel-view="${view}"]`).waitFor();
}

async function openLayers(page: Page) {
    if ((await panelView(page)) !== "layers") await page.getByTestId("nav-layers").click();
    await page.locator(`${PANEL}[data-panel-view="layers"]`).waitFor();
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

async function setOverlayVisible(page: Page, visible: boolean) {
    await openLayers(page);
    const toggle = page.getByTestId("layers-overlay");
    if ((await toggle.getAttribute("aria-checked")) !== String(visible)) {
        await toggle.click();
    }
    await closeCluePanel(page);
}

async function rapidChangesThenReload(page: Page, index: number) {
    await openClues(page);
    const row = page.getByTestId("clue-row").nth(index);
    // Two changes in quick succession, then leave before the delayed save runs.
    await row.getByTestId("clue-enabled").click();
    await row.getByTestId("clue-answer-toggle").click();
    await page.reload();
    await page.locator(".mapboxgl-canvas").waitFor();
    await openClues(page);
}

async function pinOnPhone(page: Page) {
    await page.setViewportSize({ width: 320, height: 568 });
    for (const view of ["closed", "clues", "radar"] as const) {
        if (view !== "closed") await openView(page, view);
        // Geolocation can be disabled by browser permissions, independently of layout.
        await page.waitForFunction(() => [".mapboxgl-ctrl-geolocate", 'button[aria-label="Map settings"]'].every((selector) => {
            const button = document.querySelector(selector);
            if (!button) return false;
            const { x, y, width, height } = button.getBoundingClientRect();
            return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        }));
        // The map stays visible above an open phone sheet.
        if (view !== "closed") {
            await page.waitForFunction((panelSelector) => {
                const sheet = document.querySelector(panelSelector)?.getBoundingClientRect();
                return !sheet || sheet.top > innerHeight / 4;
            }, PANEL);
        }
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId("radar-pick-map").click();
    // The bottom sheet leaves the upper map tappable while the pin is placed.
    await page.mouse.click(203, 200);
    await page.getByTestId("radar-directions").filter({ hasText: "Center pinned" }).waitFor();
    await page.waitForFunction(([pinSelector, panelSelector]) => {
        const pin = document.querySelector(pinSelector)?.getBoundingClientRect();
        const sheet = document.querySelector(panelSelector)?.getBoundingClientRect();
        return pin && sheet && pin.bottom <= sheet.top && pin.top >= 0 &&
            pin.left >= 0 && pin.right <= innerWidth;
    }, ['[data-testid="radar-center-pin"]', PANEL]);
    await page.getByTestId("radar-save-inside").click();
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

async function matchingClue(page: Page, map: "Theaters" | "Districts") {
    await closeCluePanel(page);
    await setMapStatus(page, map);
    if (map === "Districts") {
        await page.locator(".mapboxgl-canvas").click();
    } else {
        await page.locator(MARKERS).first().click();
    }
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

async function toggleLandmark(page: Page, category: number) {
    await openLayers(page);
    await page.locator(`[data-testid="layers-category"][data-category="${category}"]`).click();
}

async function toggleClueBoundaries(page: Page) {
    await openLayers(page);
    await page.getByTestId("layers-boundaries").click();
}

async function clearLandmarks(page: Page) {
    await openLayers(page);
    await page.getByTestId("layers-clear").click();
}

async function askMatchingCategory(page: Page, category: number) {
    await openViewNamed(page, "matching");
    await page.locator(`[data-testid="matching-category"][data-category="${category}"]`).click();
}

/**
 * Clicks a visible marker of one category while the question panel stays open,
 * so the journey proves the temporary layer is still answering the question.
 */
async function answerLandmark(page: Page, category: number) {
    const locate = () => page.evaluate((wanted) => {
        const panel = document
            .querySelector('[data-testid="clue-panel-body"]')
            ?.getBoundingClientRect();
        const markers = Array.from(
            document.querySelectorAll(`[data-landmark-layer="${wanted}"]`)
        );
        for (const marker of markers) {
            const rect = marker.getBoundingClientRect();
            const x = rect.left + rect.width / 2;
            const y = rect.top + rect.height / 2;
            if (x <= 0 || y <= 0 || x >= innerWidth || y >= innerHeight) continue;
            if (panel && x >= panel.left && x <= panel.right && y >= panel.top && y <= panel.bottom) {
                continue;
            }
            const hit = document.elementFromPoint(x, y);
            if (hit === marker || marker.contains(hit)) return { x, y };
        }
        return null;
    }, category);

    let point = await locate();
    if (!point) {
        await page.getByTestId("seeker-panel-collapse").click();
        await page.locator(`${PANEL}[data-collapsed="true"]`).waitFor();
        point = await locate();
    }
    if (!point) throw new Error(`No visible marker for category ${category}.`);

    await page.mouse.click(point.x, point.y);
    const popup = page.locator(POPUP);
    await popup.waitFor();
    await popup.getByRole("button", { name: "Eliminate", exact: true }).click();
    await popup.waitFor({ state: "hidden" });
}

async function toggleRemainingOverlay(page: Page) {
    await openLayers(page);
    await page.getByTestId("layers-overlay").click();
    await closeCluePanel(page);
}

async function fitRemaining(page: Page) {
    await page.getByTestId("remaining-percent").click();
}

async function dismissAskHint(page: Page) {
    await page.getByTestId("ask-hint-dismiss").click();
    await page.getByTestId("ask-hint").waitFor({ state: "detached" });
}

async function panelBack(page: Page) {
    await page.getByTestId("seeker-panel-back").click();
    await page.locator(`${PANEL}[data-panel-view="ask"]`).waitFor();
}

async function collapsePanel(page: Page) {
    await page.getByTestId("seeker-panel-collapse").click();
    await page.locator(`${PANEL}[data-collapsed="true"]`).waitFor();
}

async function reopenPanel(page: Page) {
    await page.getByTestId("seeker-panel-reopen").click();
    await page.locator(`${PANEL}[data-collapsed="false"]`).waitFor();
}

async function askMatchingClue(page: Page) {
    await openViewNamed(page, "matching");
    await page.getByTestId("matching-category").filter({ hasText: "Theaters" }).click();
    await answerLandmark(page, MapStatus.THEATERS);
}

async function askThermometerClue(page: Page) {
    // Matching markers would swallow the thermometer's map clicks.
    await setMapStatus(page, "None");
    await openViewNamed(page, "thermometer");
    await page.getByTestId("thermometer-distance").filter({ hasText: "Custom" }).click();
    await page.getByTestId("thermometer-add").click();
    await page.getByText("Click to place first point").waitFor();
    await closeCluePanel(page);
    await page.mouse.click(250, 200);
    await page.getByText("Click to place second point").waitFor();
    await page.mouse.click(500, 200);
    await page.getByText("Click to place second point").waitFor({ state: "hidden" });
    await page.locator(MARKERS).first().click();
    const popup = page.locator(POPUP);
    await popup.waitFor();
    await popup.getByRole("button", { name: "Eliminate", exact: true }).click();
    await popup.waitFor({ state: "hidden" });
}

async function pickRadarAt(page: Page, at: { x: number; y: number } = DEFAULT_RADAR_POINT) {
    await openViewNamed(page, "radar");
    await page.getByTestId("radar-pick-map").click();
    await page.getByTestId("radar-directions").filter({ hasText: "Click the map" }).waitFor();
    await page.mouse.click(at.x, at.y);
    await page.getByTestId("radar-directions").filter({ hasText: "Center pinned" }).waitFor();
}

async function phonePickRadar(page: Page) {
    await pickRadarAt(page, { x: 203, y: 200 });
    await page.waitForFunction(([pinSelector, panelSelector]) => {
        const pin = document.querySelector(pinSelector)?.getBoundingClientRect();
        const sheet = document.querySelector(panelSelector)?.getBoundingClientRect();
        return Boolean(pin && sheet && pin.bottom <= sheet.top && pin.top >= 0);
    }, ['[data-testid="radar-center-pin"]', PANEL]);
}

async function dragPanel(page: Page, dy: number) {
    const handle = page.getByTestId("seeker-panel-handle");
    const box = await handle.boundingBox();
    if (!box) throw new Error("The seeker panel handle is not visible.");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + dy, { steps: 8 });
    await page.mouse.up();
}

const SETTINGS_PANEL = '[data-testid="settings-panel"]';

async function openSettingsPanel(page: Page) {
    if (!(await page.locator(SETTINGS_PANEL).count())) {
        await page.getByRole("button", { name: "Map settings" }).click();
    }
    await page.locator(SETTINGS_PANEL).waitFor();
}

async function waitForReload(page: Page) {
    // A reload keeps the old document alive until navigation commits, so wait
    // for a token set just before the click to disappear.
    await page.waitForFunction(() => !("__tearReloadToken" in window));
    await page.locator(".mapboxgl-canvas").waitFor();
    await page.locator('[data-testid="remaining-percent"]').waitFor();
}

async function markReload(page: Page) {
    await page.evaluate(() => {
        (window as Window & { __tearReloadToken?: boolean }).__tearReloadToken = true;
    });
}

async function setDarkMode(page: Page, dark: boolean) {
    await openSettingsPanel(page);
    const toggle = page.getByLabel("Dark Mode");
    if ((await toggle.isChecked()) !== dark) {
        await toggle.click();
    }
    // Close through the popover backdrop so the next action starts from the map.
    const popover = page.locator(".MuiPopover-root").filter({ hasText: "Dark Mode" });
    const backdrop = popover.locator(".MuiBackdrop-root");
    if (await backdrop.count()) await backdrop.click({ position: { x: 60, y: 60 } });
    else await page.getByRole("button", { name: "Map settings" }).click();
    await page.locator(SETTINGS_PANEL).waitFor({ state: "detached" });
}

async function startNewGame(page: Page) {
    await openSettingsPanel(page);
    await page.getByTestId("settings-new-game").click();
    await page.locator(SETTINGS_PANEL).waitFor({ state: "detached" });
    await page.locator('[data-testid="remaining-percent"]').waitFor();
}

async function archiveRow(page: Page, index: number) {
    const row = page.getByTestId("archive-row").nth(index);
    await row.waitFor();
    return row;
}

async function viewArchive(page: Page, index: number) {
    await openSettingsPanel(page);
    await (await archiveRow(page, index)).getByTestId("archive-view").click();
    await page.getByTestId("archive-details").waitFor();
}

async function restoreArchive(page: Page, index: number) {
    await openSettingsPanel(page);
    await (await archiveRow(page, index)).getByTestId("archive-restore").click();
    await page.locator(SETTINGS_PANEL).waitFor({ state: "detached" });
    const savedClues = await page.evaluate(() => {
        const raw = localStorage.getItem("jetlag-helper-state");
        return raw ? (JSON.parse(raw) as SavedState).clues.length : 0;
    });
    await page
        .getByTestId("nav-clues")
        .filter({ hasText: String(savedClues) })
        .waitFor();
}

async function deleteArchive(page: Page, index: number) {
    await openSettingsPanel(page);
    await (await archiveRow(page, index)).getByTestId("archive-delete").click();
}

async function clearLocalData(page: Page) {
    await openSettingsPanel(page);
    await page.getByTestId("settings-clear-data").click();
    await markReload(page);
    await page.getByTestId("clear-data-confirm").click();
    await waitForReload(page);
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
            case "pinOnPhone":
                await pinOnPhone(page);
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
                    .getByTestId("nav-clues")
                    .filter({ hasText: String(savedClues) })
                    .waitFor();
                break;
            }
            case "setOverlayVisible":
                await setOverlayVisible(page, action.visible);
                break;
            case "rapidChangesThenReload":
                await rapidChangesThenReload(page, action.index);
                break;
            case "matchingClue":
                await matchingClue(page, "Theaters");
                break;
            case "districtClue":
                await matchingClue(page, "Districts");
                break;
            case "thermometerClue":
                await thermometerClue(page);
                break;
            case "noop":
                break;
            case "dismissAskHint":
                await dismissAskHint(page);
                break;
            case "openAsk":
                await openAsk(page);
                break;
            case "openLayers":
                await openLayers(page);
                break;
            case "askRadar":
                await openViewNamed(page, "radar");
                break;
            case "askMatching":
                await openViewNamed(page, "matching");
                break;
            case "askThermometer":
                await openViewNamed(page, "thermometer");
                break;
            case "panelBack":
                await panelBack(page);
                break;
            case "collapsePanel":
                await collapsePanel(page);
                break;
            case "reopenPanel":
                await reopenPanel(page);
                break;
            case "askMatchingClue":
                await askMatchingClue(page);
                break;
            case "askThermometerClue":
                await askThermometerClue(page);
                break;
            case "toggleLayersOverlay":
                await openLayers(page);
                await page.getByTestId("layers-overlay").click();
                break;
            case "phoneNav":
                await page.setViewportSize({ width: 390, height: 844 });
                await page.getByTestId("nav-ask").waitFor();
                break;
            case "phonePickRadar":
                await phonePickRadar(page);
                break;
            case "pickRadarAt":
                await pickRadarAt(page, action.at);
                break;
            case "dragPanel":
                await dragPanel(page, action.dy);
                break;
            case "openSettings":
                await openSettingsPanel(page);
                break;
            case "setDarkMode":
                await setDarkMode(page, action.dark);
                break;
            case "setMapStyle":
                await setMapStatus(page, action.status);
                break;
            case "startNewGame":
                await startNewGame(page);
                break;
            case "viewArchive":
                await viewArchive(page, action.index);
                break;
            case "restoreArchive":
                await restoreArchive(page, action.index);
                break;
            case "deleteArchive":
                await deleteArchive(page, action.index);
                break;
            case "clearLocalData":
                await clearLocalData(page);
                break;
            case "toggleLandmark":
                await toggleLandmark(page, action.category);
                break;
            case "toggleClueBoundaries":
                await toggleClueBoundaries(page);
                break;
            case "clearLandmarks":
                await clearLandmarks(page);
                break;
            case "askMatchingCategory":
                await askMatchingCategory(page, action.category);
                break;
            case "answerLandmark":
                await answerLandmark(page, action.category);
                break;
            case "toggleRemainingOverlay":
                await toggleRemainingOverlay(page);
                break;
            case "fitRemaining":
                await fitRemaining(page);
                break;
        }
        await page.clock.fastForward(SAVE_DELAY_MS);
    },
    async observe({ page }) {
        await page.locator('[data-testid="remaining-percent"]').waitFor();
        const state = await page.evaluate(() => {
            const raw = localStorage.getItem("jetlag-helper-state");
            const saved = raw ? (JSON.parse(raw) as SavedState & { version: number }) : null;
            const preferencesRaw = localStorage.getItem("jetlag-helper-preferences");
            const preferences = preferencesRaw ? JSON.parse(preferencesRaw) : null;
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
                preferences,
                archivesRaw: localStorage.getItem("jetlag-helper-archives"),
                rows,
                panel:
                    document
                        .querySelector('[data-testid="clue-panel-body"]')
                        ?.getAttribute("data-panel-view") ?? null,
                conflict: Boolean(document.querySelector('[data-testid="clue-conflict"]')),
                remainingText:
                    document
                        .querySelector('[data-testid="remaining-percent"]')
                        ?.textContent?.replace(/\s+/g, " ")
                        .trim() ?? null,
                remainingFitEnabled: (() => {
                    const badge = document.querySelector<HTMLButtonElement>(
                        '[data-testid="remaining-percent"]'
                    );
                    return badge ? !badge.disabled : false;
                })(),
            };
        });

        const clues = state.saved?.clues ?? [];
        const activeClues = clues.filter((clue) => clue.enabled).length;
        const overlayVisible = state.preferences?.overlayVisible ?? true;
        const expectedOverlay = overlayVisible && activeClues > 0 && !state.conflict;
        const mapUi = await page.evaluate((panelSelector) => {
            const hint = document.querySelector('[data-testid="ask-hint"]');
            const panel = document.querySelector(panelSelector);
            const buttons = ["nav-clues", "nav-ask", "nav-layers"].map((id) =>
                document.querySelector(`[data-testid="${id}"]`)
            );
            const reachable = buttons.every((button) => {
                if (!button) return false;
                const { x, y, width, height } = button.getBoundingClientRect();
                if (width === 0 || height === 0) return false;
                if (x < 0 || y < 0 || x + width > innerWidth || y + height > innerHeight) {
                    return false;
                }
                const hit = document.elementFromPoint(x + width / 2, y + height / 2);
                return Boolean(hit && button.contains(hit));
            });
            const lowerHalf = buttons.every((button) => {
                if (!button) return false;
                const { y, height } = button.getBoundingClientRect();
                return y + height / 2 > innerHeight / 2;
            });
            const pin = document
                .querySelector('[data-testid="radar-center-pin"]')
                ?.getBoundingClientRect();
            const sheet = panel?.getBoundingClientRect();
            const layerRoot = document.querySelector("[data-landmark-layers]");
            const visibleLayers = (layerRoot?.getAttribute("data-landmark-layers") ?? "")
                .split(/\s+/)
                .filter(Boolean)
                .map(Number);
            const markerColors = Array.from(
                document.querySelectorAll("[data-landmark-layer]")
            ).map((marker) => ({
                layer: Number(marker.getAttribute("data-landmark-layer")),
                color: getComputedStyle(marker).backgroundColor,
            }));
            const pinVisible = Boolean(
                pin &&
                    pin.top >= 0 &&
                    pin.left >= 0 &&
                    pin.right <= innerWidth &&
                    pin.bottom <= innerHeight &&
                    (!sheet ||
                        pin.bottom <= sheet.top ||
                        pin.right <= sheet.left ||
                        pin.left >= sheet.right)
            );
            return {
                askHint: Boolean(hint),
                hintDismissed:
                    localStorage.getItem("jetlag-helper-ask-hint-dismissed") === "1",
                canGoBack: Boolean(document.querySelector('[data-testid="seeker-panel-back"]')),
                panelCollapsed: panel?.getAttribute("data-collapsed") === "true",
                panelRect: sheet
                    ? { left: sheet.left, top: sheet.top, right: sheet.right, bottom: sheet.bottom }
                    : null,
                viewport: { width: innerWidth, height: innerHeight },
                nav: {
                    reachable,
                    lowerHalf,
                    labels: buttons.map((button) => button?.textContent?.trim() ?? ""),
                },
                pinVisible,
                settingsOpen: Boolean(document.querySelector('[data-testid="settings-panel"]')),
                settingsGroups: {
                    appearance: Boolean(document.querySelector('[data-testid="settings-appearance"]')),
                    game: Boolean(document.querySelector('[data-testid="settings-game"]')),
                    data: Boolean(document.querySelector('[data-testid="settings-data"]')),
                },
                archives: Array.from(document.querySelectorAll('[data-testid="archive-row"]')).map(
                    (row) => ({
                        clueCount: Number(row.getAttribute("data-clue-count")),
                        remaining: row.getAttribute("data-remaining"),
                        date: row.getAttribute("data-started-at"),
                        details:
                            row.querySelector('[data-testid="archive-details"]')
                                ?.textContent?.replace(/\s+/g, " ").trim() ?? null,
                    })
                ),
                visibleLayers,
                markerColors,
                clueBoundariesDrawn:
                    layerRoot?.getAttribute("data-clue-boundaries") === "on",
                controls: {
                    ask: Boolean(document.querySelector('[data-testid="ask-panel"]')),
                    radar: Boolean(document.querySelector('[data-testid="radar-form"]')),
                    matching: Boolean(document.querySelector('[data-testid="matching-panel"]')),
                    thermometer: Boolean(document.querySelector('[data-testid="thermometer-panel"]')),
                    layers: Boolean(document.querySelector('[data-testid="layers-panel"]')),
                },
            };
        }, PANEL);
        return {
            thermometers: state.saved?.thermometerPairs.length ?? 0,
            clues: clues.length,
            activeClues,
            ids: clues.map((clue) => clue.id),
            labels: clues.map((clue) => clue.label),
            kinds: clues.map((clue) => clue.kind),
            answers: clues.map((clue) => clue.answer),
            enabled: clues.map((clue) => clue.enabled),
            answeredAt: clues.map((clue) => clue.answeredAt),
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
            remainingText: state.remainingText,
            remainingFitEnabled: state.remainingFitEnabled,
            view: state.preferences?.viewState ?? state.saved?.viewState ?? null,
            overlayVisible,
            isDarkMode: state.preferences?.isDarkMode ?? false,
            savedVersion: state.saved?.version ?? null,
            savedArchives: state.archivesRaw
                ? (JSON.parse(state.archivesRaw) as GameArchiveSnapshot[]).map((archive) => ({
                    clueCount: archive.clueCount,
                    remainingFraction: archive.remainingFraction,
                }))
                : [],
            ...mapUi,
            mapStatus: state.preferences?.mapStatus ?? state.saved?.mapStatus ?? null,
            landmarkLayers: state.preferences?.landmarkLayers ??
                (state.preferences?.mapStatus ? [state.preferences.mapStatus] : []),
            clueBoundariesVisible: state.preferences?.clueBoundariesVisible ?? true,
        };
    },
    close: ({ browser }) => browser.close(),
});

export { SECOND_RADAR_POINT, THIRD_RADAR_POINT };
