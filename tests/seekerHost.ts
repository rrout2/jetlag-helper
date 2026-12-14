import { host } from "@anomaly/tear/mbt";
import { circle } from "@turf/turf";
import type { Browser, Page } from "playwright-core";

import type { SavedState } from "../src/utils/saveState";
import { MapStatus } from "../src/consts/mapLayers";
import { DRAFT_STORAGE_KEY, type QuestionDraft } from "../src/utils/questionDraft";
import type { PendingQuestion } from "../src/utils/pendingQuestions";
import type { ThermometerMetadata } from "../src/utils/thermometerMetadata";
import { ACTIVE_WALK_STORAGE_KEY, type ActiveWalk } from "../src/utils/liveWalk";
import { SAVE_DELAY_MS, launchPage } from "./thermometerHost";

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
    | { op: "reverseClue"; index: number }
    | { op: "expandClue"; index: number }
    | { op: "removeClue"; index: number }
    | { op: "editRadarRadius"; index: number; miles: string }
    | {
          op: "editRadarCenter";
          index: number;
          at: { x: number; y: number };
          pan?: boolean;
      }
    | { op: "clickClueBoundary"; index: number }
    | { op: "clickHiddenBoundary"; index: number }
    | { op: "editClue"; index: number }
    | { op: "saveClueEdits" }
    | { op: "cancelClueEdit" }
    | { op: "editThermometerTarget"; preset: number }
    | { op: "reload" }
    | { op: "toggleRemainingOverlay" }
    | { op: "fitRemaining" }
    | { op: "setOverlayVisible"; visible: boolean }
    | { op: "rapidChangesThenReload"; index: number }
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
    | { op: "matchingSearch"; query: string }
    | { op: "matchingClearSearch" }
    | { op: "answerLandmark"; category: number }
    | { op: "matchingPickAt"; at: { x: number; y: number } }
    | { op: "matchingSelectPreview"; answer: "keep" | "exclude" }
    | { op: "matchingAnswer"; answer: "keep" | "exclude" }
    | { op: "matchingOverride"; category: number; name: string }
    | { op: "matchingUseNearest" }
    | { op: "matchingTapDistrict"; at: MapGeoPoint }
    | { op: "matchingPickGeo"; at: MapGeoPoint }
    | { op: "zoomOut"; times: number }
    | { op: "matchingConfirmCrosshair"; drag?: { dx: number; dy: number } }
    | { op: "discardMatchingDraft" }
    | { op: "phoneNav" }
    | { op: "phonePickRadar" }
    | { op: "pickRadarAt"; at?: { x: number; y: number } }
    | { op: "dragPanel"; dy: number }
    | { op: "openSettings" }
    | { op: "setDarkMode"; dark: boolean }
    | { op: "setMapStyle"; style: string }
    | { op: "startNewGame" }
    | { op: "viewArchive"; index: number }
    | { op: "restoreArchive"; index: number }
    | { op: "deleteArchive"; index: number }
    | { op: "cancelClearLocalData" }
    | { op: "clearLocalData" }
    | { op: "mockLocation"; mode: LocationMode }
    | { op: "resolveLocation" }
    | { op: "moveLocation"; at: { latitude: number; longitude: number } }
    | { op: "openRadarPrompt" }
    | { op: "openMatchingPrompt" }
    | { op: "resumeDraft" }
    | { op: "discardSavedDraft" }
    | { op: "discardDraftAndStart" }
    | { op: "discardRadarDraft" }
    | { op: "closePanel" }
    | { op: "setRadarRadius"; preset?: number; custom?: string }
    | { op: "selectRadarPreview"; answer: "keep" | "exclude" }
    | { op: "answerRadar"; answer: "keep" | "exclude" }
    | {
          op: "savePendingRadar";
          radius: { preset: number } | { custom: string };
      }
    | { op: "savePendingMatching"; category: number }
    | { op: "setThermometerTarget"; preset: number }
    | { op: "startThermometerWalk" }
    | { op: "confirmThermometerFinish" }
    | { op: "setAsideThermometer" }
    | { op: "openPendingFromMap" }
    | { op: "openPending"; index: number }
    | { op: "answerPending"; index: number; answer: "keep" | "exclude" }
    | { op: "undoAnswer" }
    | { op: "reviewConflict" }
    | {
          op: "phoneConfirmCrosshair";
          drag?: { dx: number; dy: number };
      };

export type LocationMode = "fixed" | "moving" | "denied" | "delayed";

/** A geographic point the host projects into the current map viewport. */
export type MapGeoPoint = { longitude: number; latitude: number };

const LOCATION_A = { latitude: 37.7749, longitude: -122.4194 };
const LOCATION_B = { latitude: 37.7849, longitude: -122.4094 };
const LOCATION_C = { latitude: 37.7649, longitude: -122.4294 };

type ClueRow = {
    id: string | null;
    kind: string | null;
    answer: string | null;
    enabled: boolean;
    conflictCause: boolean;
    conflicting: boolean;
    /** Absolute answer time as rendered and as an ISO attribute. */
    timestamp: string | null;
    timestampIso: string | null;
    impact: string | null;
    remaining: string | null;
    details: string | null;
    expanded: boolean;
};

type ArchiveRow = {
    clueCount: number | null;
    remaining: string | null;
    /** A zero-area game reports its conflict beside the percentage. */
    remainingConflict: boolean;
    date: string | null;
    details: string | null;
};

type GameArchiveSnapshot = { clueCount: number; remainingFraction: number | null };

export type SeekerSnapshot = {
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
    /** The rendered explanation of an empty search area, or null. */
    conflictDetail: string | null;
    /** A Review clues action is reachable from the result or the badge. */
    reviewAvailable: boolean;
    panel: string | null;
    rows: ClueRow[];
    /** Clue whose details are open and whose area is highlighted on the map. */
    inspectedClue: string | null;
    remainingOverlay: boolean;
    remainingText: string | null;
    remainingFitEnabled: boolean;
    view: { longitude: number; latitude: number; zoom?: number } | null;
    overlayVisible: boolean;
    isDarkMode: boolean;
    /** The basemap chosen in Appearance, independent of dark mode. */
    mapStyle: string | null;
    /** The map style actually applied to the rendered map. */
    mapStyleApplied: string | null;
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
    /** Settings and local game management. */
    settingsOpen: boolean;
    settingsGroups: { appearance: boolean; game: boolean; data: boolean };
    archives: ArchiveRow[];
    savedArchives: { clueCount: number; remainingFraction: number | null }[];
    /** The single persisted draft slot, read back from storage. */
    draft: QuestionDraft | null;
    locationStatus: string | null;
    draftPrompt: boolean;
    draftBanner: boolean;
    crosshair: boolean;
    confirmCrosshair: boolean;
    /** Saved landmark layer choices. Temporary question layers never appear here. */
    landmarkLayers: number[];
    clueBoundariesVisible: boolean;
    /** Landmark layers currently painted on the map, including a temporary question layer. */
    visibleLayers: number[];
    clueBoundariesDrawn: boolean;
    markerColors: { layer: number; color: string }[];
    /** Reversible radar outcome previews, as user-visible percentages. */
    preview: {
        keep: number | null;
        exclude: number | null;
        selected: string | null;
    } | null;
    /** Brief post-answer result shown over the map. */
    summary: {
        answer: string | null;
        conflict: boolean;
        impact: string | null;
        remaining: string | null;
        impactPercent: number | null;
        remainingPercent: number | null;
    } | null;
    /** The Matching question: proposed landmark, region and both previews. */
    matching: {
        category: number | null;
        name: string | null;
        distance: string | null;
        anchor: string | null;
        overridden: boolean;
        canAnswer: boolean;
        /** True when the category is Districts, selected by containment. */
        isDistrict: boolean;
        /** The stable key of the proposed or overridden occurrence. */
        sourceKey: string | null;
        preview: {
            keep: number | null;
            exclude: number | null;
            selected: string | null;
        } | null;
        locationStatus: string | null;
        search: {
            present: boolean;
            query: string | null;
            accessibleName: string | null;
            inputType: string | null;
            statusRole: string | null;
            statusLive: string | null;
            statusText: string | null;
            clearPresent: boolean;
            visibleCategories: number[];
            visibleLabels: string[];
            noMatches: boolean;
            inputHeight: number | null;
            inputReachable: boolean;
            clearHeight: number | null;
        };
    } | null;
    /** Matching metadata carried by each recorded clue, aligned with `ids`. */
    matchingMetadata: ({
        category: number;
        sourceKey: string;
        label: string;
        anchor: { longitude: number; latitude: number } | null;
    } | null)[];
    /** Thermometer endpoint/target metadata carried by each recorded clue. */
    thermometerMetadata: (ThermometerMetadata | null)[];
    radarSaveDisabled: boolean;
    radarRadiusError: string | null;
    /** Questions waiting for the hider, read from the saved game. */
    pending: {
        count: number;
        ids: string[];
        kinds: string[];
        labels: (string | undefined)[];
        askedAt: string[];
        centers: ({ longitude: number; latitude: number } | null)[];
        radii: number[];
    };
    pendingRows: {
        id: string | null;
        kind: string | null;
        label: string | null;
        detail: string | null;
    }[];
    /** The map-level shortcut to the awaiting-answer queue. */
    pendingIndicator: { count: number; text: string } | null;
    pendingPanel: {
        kind: string | null;
        detail: string | null;
        answers: string[];
    } | null;
    /** The frozen pending question drawn on the map while its detail is open. */
    pendingGeometry: string | null;
    /** A live walk kept outside the single draft slot. */
    activeWalk: ActiveWalk | null;
    /** The retired Zapper control is gone from every visible surface. */
    zapperOffered: boolean;
};

const PANEL = '[data-testid="clue-panel-body"]';
const SOURCE_COLOR = { r: 0x16, g: 0x85, b: 0x79 };
const SOURCE_COLOR_TOLERANCE = 50;
const DEFAULT_RADAR_POINT = { x: 650, y: 140 };
const SECOND_RADAR_POINT = { x: 650, y: 500 };
const THIRD_RADAR_POINT = { x: 650, y: 300 };

/** Read a user-visible percentage for comparisons between previews and results. */
function percentValue(text: string | null | undefined): number | null {
    const match = /([<>]?[\d.]+)%/.exec(text ?? "");
    if (!match) return null;
    const value = Number(match[1].replace(/[<>]/g, ""));
    return match[1].startsWith("<") ? value / 2 : value;
}

async function panelView(page: Page): Promise<string | null> {
    return page.evaluate((selector) =>
        document.querySelector(selector)?.getAttribute("data-panel-view") ?? null, PANEL);
}

async function settleDraftPrompt(page: Page) {
    if (await page.getByTestId("draft-replace").count()) {
        await page.getByTestId("draft-discard-and-start").click();
    }
}

async function chooseAsk(page: Page, view: "radar" | "matching" | "thermometer") {
    await page.getByTestId(`ask-${view}`).click();
    await settleDraftPrompt(page);
    await page.locator(`${PANEL}[data-panel-view="${view}"]`).waitFor();
    if (view === "matching") {
        // Let the opening location settle so a journey can read the fallback.
        await page
            .locator('[data-testid="matching-location-status"][data-status]')
            .waitFor();
    }
}

async function openView(page: Page, view: "radar" | "clues") {
    if ((await panelView(page)) !== view) {
        if (view === "clues") {
            await page.getByTestId("nav-clues").click();
        } else {
            if ((await panelView(page)) !== "ask") await page.getByTestId("nav-ask").click();
            await chooseAsk(page, "radar");
        }
    }
    await page.locator(`${PANEL}[data-panel-view="${view}"]`).waitFor();
}

async function openAsk(page: Page) {
    if ((await panelView(page)) !== "ask") await page.getByTestId("nav-ask").click();
    await page.locator(`${PANEL}[data-panel-view="ask"]`).waitFor();
}

async function openViewNamed(
    page: Page,
    view: "ask" | "radar" | "matching" | "thermometer"
) {
    if (view === "ask") {
        await openAsk(page);
        return;
    }
    await openAsk(page);
    await chooseAsk(page, view);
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
    await page.getByTestId("answer-summary").waitFor();
    await page.locator(PANEL).waitFor({ state: "detached" });
}

async function toggleClue(page: Page, index: number) {
    await openClues(page);
    await page.getByTestId("clue-row").nth(index).getByTestId("clue-enabled").click();
}

async function reverseClue(page: Page, index: number) {
    await openClues(page);
    await page.getByTestId("clue-row").nth(index).getByTestId("clue-answer-toggle").click();
}

async function expandClue(page: Page, index: number) {
    await openClues(page);
    await page.getByTestId("clue-row").nth(index).getByTestId("clue-expand").click();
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

async function confirmCrosshair(
    page: Page,
    drag?: { dx: number; dy: number }
) {
    await page.getByTestId("radar-pick-map").click();
    await page.getByTestId("radar-crosshair").waitFor();
    if (drag) {
        const start = { x: 195, y: 210 };
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(start.x + drag.dx, start.y + drag.dy, { steps: 8 });
        await page.mouse.up();
        // Let map inertia settle before the seeker confirms the crosshair.
        await page.clock.fastForward(1_000);
    }
    await page.getByTestId("radar-confirm-crosshair").click();
    await page.getByTestId("radar-directions").filter({ hasText: "Center pinned" }).waitFor();
    await page.waitForFunction(([pinSelector, panelSelector]) => {
        const pin = document.querySelector(pinSelector)?.getBoundingClientRect();
        const sheet = document.querySelector(panelSelector)?.getBoundingClientRect();
        return Boolean(
            pin &&
                sheet &&
                pin.top >= 0 &&
                pin.left >= 0 &&
                pin.right <= innerWidth &&
                pin.bottom <= innerHeight &&
                (pin.bottom <= sheet.top ||
                    pin.right <= sheet.left ||
                    pin.left >= sheet.right)
        );
    }, ['[data-testid="radar-center-pin"]', PANEL]);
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
    // The crosshair replaces tap-to-place so a finger never hides the point.
    await confirmCrosshair(page);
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

async function openClueEditor(page: Page, index: number) {
    await openClues(page);
    await page.getByTestId("clue-row").nth(index).getByTestId("clue-edit").click();
    await page
        .locator(
            `${PANEL}:is([data-panel-view="radar"], [data-panel-view="matching"], [data-panel-view="thermometer"])`
        )
        .waitFor();
}

async function saveClueEdits(page: Page) {
    const view = await panelView(page);
    const testId = view === "radar"
        ? "radar-save-edits"
        : view === "matching"
            ? "matching-save-edits"
            : "thermometer-save-edits";
    await page.getByTestId(testId).click();
    await page.locator(`${PANEL}[data-panel-view="clues"]`).waitFor();
}

async function cancelClueEdit(page: Page) {
    const view = await panelView(page);
    const testId = view === "radar"
        ? "radar-cancel"
        : view === "matching"
            ? "matching-cancel-edit"
            : "thermometer-cancel-edit";
    await page.getByTestId(testId).click();
    await page.locator(`${PANEL}[data-panel-view="clues"]`).waitFor();
}

async function editThermometerTarget(page: Page, preset: number) {
    await page
        .locator(`[data-testid="thermometer-target"][data-target-miles="${preset}"]`)
        .click();
}

/**
 * Sample along each painted edge, not only at vertices. A long boundary such as
 * a Thermometer divider can cross the viewport while every vertex is outside it.
 */
function sampleRing(
    ring: [number, number][]
): MapGeoPoint[] {
    const points: MapGeoPoint[] = [];
    for (let index = 0; index < ring.length - 1; index++) {
        const [longitudeA, latitudeA] = ring[index];
        const [longitudeB, latitudeB] = ring[index + 1];
        for (const fraction of [0, 0.25, 0.5, 0.75]) {
            points.push({
                longitude: longitudeA + (longitudeB - longitudeA) * fraction,
                latitude: latitudeA + (latitudeB - latitudeA) * fraction,
            });
        }
    }
    return points;
}

/**
 * Tap a real painted clue outline. Candidates come from the same geometry the
 * map draws; the first one that projects inside the viewport, outside the clue
 * panel and onto the map canvas is clicked, so the journey cannot fall back to
 * a region centre or a marker.
 */
async function clickClueBoundary(page: Page, index: number) {
    await closeCluePanel(page);
    await clickBoundaryPoint(page, index, true);
}

async function clickHiddenBoundary(page: Page, index: number) {
    await closeCluePanel(page);
    await clickBoundaryPoint(page, index, false);
}

async function clickBoundaryPoint(page: Page, index: number, expectDetails: boolean) {
    const clue = await page.evaluate((wanted) => {
        const raw = localStorage.getItem("jetlag-helper-state");
        const saved = raw ? (JSON.parse(raw) as SavedState) : null;
        return saved?.clues[wanted] ?? null;
    }, index);
    if (!clue) throw new Error(`No saved clue at index ${index}.`);

    const rings: [number, number][][] = clue.kind === "radar"
        ? [circle(
            [clue.center.longitude, clue.center.latitude],
            clue.radiusMiles,
            { units: "miles", steps: 64 }
        ).geometry.coordinates[0] as [number, number][]]
        : clue.area.type === "Polygon"
            ? clue.area.coordinates as [number, number][][]
            : clue.area.coordinates.flatMap(
                (polygon) => polygon as [number, number][][]
            );
    const candidates = rings.flatMap(sampleRing);

    for (const point of candidates) {
        try {
            const { x, y } = await mapScreenFor(page, point);
            const onCanvas = await page.evaluate(({ x, y }) => {
                const hit = document.elementFromPoint(x, y);
                return Boolean(hit?.classList.contains("mapboxgl-canvas"));
            }, { x, y });
            if (!onCanvas) continue;
            await page.mouse.click(x, y);
            if (expectDetails) {
                await page.locator(`${PANEL}[data-panel-view="clues"]`).waitFor();
            } else {
                await page.locator(PANEL).waitFor({ state: "detached", timeout: 1_000 });
            }
            return;
        } catch {
            // Try the next point on the outline.
        }
    }
    throw new Error(`No visible boundary point for clue ${index}.`);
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
    if ((await panelView(page)) !== "matching") await openViewNamed(page, "matching");
    await page.locator(`[data-testid="matching-category"][data-category="${category}"]`).click();
}

async function matchingSearch(page: Page, query: string) {
    if ((await panelView(page)) !== "matching") await openViewNamed(page, "matching");
    await page.getByTestId("matching-category-search").fill(query);
}

async function matchingClearSearch(page: Page) {
    if ((await panelView(page)) !== "matching") await openViewNamed(page, "matching");
    await page.getByTestId("matching-category-search-clear").click();
    await page
        .getByTestId("matching-category-search-clear")
        .waitFor({ state: "detached" });
}

/**
 * Clicks a visible marker of one category while the question panel stays open,
 * so the journey proves the temporary layer is still answering the question.
 */
async function clickLandmark(
    page: Page,
    category: number,
    name?: string,
    notName?: string
) {
    const locate = () => page.evaluate(({ wanted, wantedName, excludedName }) => {
        const panel = document
            .querySelector('[data-testid="clue-panel-body"]')
            ?.getBoundingClientRect();
        const markers = Array.from(
            document.querySelectorAll(`[data-landmark-layer="${wanted}"]`)
        ).filter((marker) => {
            const markerName = marker.getAttribute("data-landmark-name");
            return (!wantedName || markerName === wantedName) &&
                (!excludedName || markerName !== excludedName);
        });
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
    }, { wanted: category, wantedName: name, excludedName: notName });

    let point = await locate();
    let wasCollapsed = false;
    if (!point) {
        await page.getByTestId("seeker-panel-collapse").click();
        await page.locator(`${PANEL}[data-collapsed="true"]`).waitFor();
        wasCollapsed = true;
        point = await locate();
    }
    // Geolocation can leave the map zoomed too far in to show any landmark;
    // zoom out as a seeker would before choosing one.
    for (let attempt = 0; !point && attempt < 5; attempt++) {
        await page.locator(".mapboxgl-ctrl-zoom-out").click();
        await page.clock.fastForward(1_000);
        point = await locate();
    }
    if (!point) throw new Error(`No visible marker for category ${category}.`);

    await page.mouse.click(point.x, point.y);
    if (wasCollapsed) {
        await page.getByTestId("seeker-panel-reopen").click();
        await page.locator(`${PANEL}[data-collapsed="false"]`).waitFor();
    }
}

async function answerLandmark(page: Page, category: number) {
    await clickLandmark(page, category);
    await page.getByTestId("matching-selection-name").waitFor();
    await matchingAnswer(page, "exclude");
}

async function matchingAnswer(page: Page, answer: "keep" | "exclude") {
    await page.getByTestId(`matching-save-${answer}`).click();
    await page.getByTestId("answer-summary").waitFor();
    await page.locator(PANEL).waitFor({ state: "detached" });
}

async function matchingPickAt(page: Page, at: { x: number; y: number }) {
    if ((await panelView(page)) !== "matching") await openViewNamed(page, "matching");
    await page.getByTestId("matching-pick-map").click();
    await page
        .getByTestId("matching-map-direction")
        .filter({ hasText: "Click the map" })
        .waitFor();
    await page.mouse.click(at.x, at.y);
    await page.getByTestId("matching-selection-name").waitFor();
}

async function matchingSelectPreview(page: Page, answer: "keep" | "exclude") {
    if ((await panelView(page)) !== "matching") await openViewNamed(page, "matching");
    await page.getByTestId(`matching-preview-${answer}`).click();
}

async function matchingOverride(page: Page, category: number, name: string) {
    // An empty name means "any landmark other than the current proposal",
    // which keeps the journey independent of where the map is looking.
    const excluded = name || (await page
        .getByTestId("matching-selection-name")
        .textContent())?.trim();
    await clickLandmark(page, category, name || undefined, excluded);
    await page.getByTestId("matching-selection-name").waitFor();
}

async function matchingUseNearest(page: Page) {
    await page.getByTestId("matching-use-nearest").click();
    await page.getByTestId("matching-use-nearest").waitFor({ state: "detached" });
}

/**
 * Project a geographic point through the saved map view so a journey can name
 * a real street corner instead of depending on screen coordinates. Mapbox's
 * default view has no bearing or pitch.
 */
async function mapScreenFor(
    page: Page,
    point: MapGeoPoint
): Promise<{ x: number; y: number }> {
    await page.clock.fastForward(1_000);
    const view = await page.evaluate(() => {
        const raw = localStorage.getItem("jetlag-helper-preferences");
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { viewState?: { longitude: number; latitude: number; zoom?: number } };
        return parsed.viewState ?? null;
    });
    const center = view ?? { longitude: -122.43, latitude: 37.76, zoom: 12 };
    const zoom = center.zoom ?? 12;
    const viewport = page.viewportSize() ?? { width: 800, height: 600 };
    const scale = 512 * 2 ** zoom;
    const project = ({ longitude, latitude }: MapGeoPoint) => {
        const x = ((longitude + 180) / 360) * scale;
        const sine = Math.sin((latitude * Math.PI) / 180);
        const y = (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * scale;
        return { x, y };
    };
    const mapCenter = project(center);
    const target = project(point);
    const x = Math.round(viewport.width / 2 + target.x - mapCenter.x);
    const y = Math.round(viewport.height / 2 + target.y - mapCenter.y);
    if (x < 4 || y < 4 || x > viewport.width - 4 || y > viewport.height - 4) {
        throw new Error(
            `Point ${point.longitude},${point.latitude} is outside the map view ` +
            `(center ${center.longitude},${center.latitude} zoom ${zoom}, screen ${x},${y}).`
        );
    }
    const covered = await page.evaluate(({ x, y }) => {
        const panel = document
            .querySelector('[data-testid="clue-panel-body"]')
            ?.getBoundingClientRect();
        return Boolean(panel && x >= panel.left && x <= panel.right && y >= panel.top && y <= panel.bottom);
    }, { x, y });
    if (covered) {
        throw new Error(`Point ${point.longitude},${point.latitude} is hidden by the panel.`);
    }
    return { x, y };
}

async function waitForMatchingSelection(page: Page) {
    await page
        .locator('[data-testid="matching-selection-name"], [data-testid="matching-no-selection"]')
        .first()
        .waitFor();
}

/** Choose the district under a geographic point without entering placement mode. */
async function matchingTapDistrict(page: Page, point: MapGeoPoint) {
    if ((await panelView(page)) !== "matching") await openViewNamed(page, "matching");
    const { x, y } = await mapScreenFor(page, point);
    await page.mouse.click(x, y);
    await waitForMatchingSelection(page);
}

/** Move the search point to a geographic point through matching placement. */
async function matchingPickGeo(page: Page, point: MapGeoPoint) {
    if ((await panelView(page)) !== "matching") await openViewNamed(page, "matching");
    await page.getByTestId("matching-pick-map").click();
    await page
        .getByTestId("matching-map-direction")
        .filter({ hasText: "Click the map" })
        .waitFor();
    const { x, y } = await mapScreenFor(page, point);
    await page.mouse.click(x, y);
    await waitForMatchingSelection(page);
}

/** Zoom the map out so city-wide questions such as districts are in view. */
async function zoomOut(page: Page, times: number) {
    for (let index = 0; index < times; index++) {
        await page.locator(".mapboxgl-ctrl-zoom-out").click();
        await page.clock.fastForward(1_000);
    }
}

async function discardMatchingDraft(page: Page) {
    await page.getByTestId("matching-discard-draft").click();
    await page.locator(PANEL).waitFor({ state: "detached" });
}

async function matchingConfirmCrosshair(
    page: Page,
    drag?: { dx: number; dy: number }
) {
    if ((await panelView(page)) !== "matching") await openViewNamed(page, "matching");
    await page.getByTestId("matching-pick-map").click();
    await page.getByTestId("radar-crosshair").waitFor();
    if (drag) {
        const start = { x: 195, y: 210 };
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(start.x + drag.dx, start.y + drag.dy, { steps: 8 });
        await page.mouse.up();
        await page.clock.fastForward(1_000);
    }
    await page.getByTestId("matching-confirm-crosshair").click();
    await page.getByTestId("matching-selection-name").waitFor();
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
    await openViewNamed(page, "thermometer");
    await page.getByTestId("thermometer-place-start").click();
    await page
        .getByTestId("thermometer-directions")
        .filter({ hasText: "Click the map to place the start" })
        .waitFor();
    await page.mouse.click(520, 180);
    await page.getByTestId("thermometer-place-finish").click();
    await page
        .getByTestId("thermometer-directions")
        .filter({ hasText: "Click the map to place the finish" })
        .waitFor();
    await page.mouse.click(620, 420);
    await page.getByTestId("thermometer-save-colder").click();
    await page.getByTestId("answer-summary").waitFor();
    await page.locator(PANEL).waitFor({ state: "detached" });
}

async function pickRadarAt(page: Page, at: { x: number; y: number } = DEFAULT_RADAR_POINT) {
    if ((await panelView(page)) !== "radar") await openView(page, "radar");
    await page.getByTestId("radar-pick-map").click();
    await page.getByTestId("radar-directions").filter({ hasText: "Click the map" }).waitFor();
    await page.mouse.click(at.x, at.y);
    await page.getByTestId("radar-directions").filter({ hasText: "Center pinned" }).waitFor();
}

async function phonePickRadar(page: Page) {
    await openViewNamed(page, "radar");
    await confirmCrosshair(page);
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

async function closeSettings(page: Page) {
    // Close through the popover backdrop so the next action starts from the map.
    const popover = page.locator(".MuiPopover-root").filter({ hasText: "Appearance" });
    const backdrop = popover.locator(".MuiBackdrop-root");
    if (await backdrop.count()) await backdrop.click({ position: { x: 60, y: 60 } });
    else await page.getByRole("button", { name: "Map settings" }).click();
    await page.locator(SETTINGS_PANEL).waitFor({ state: "detached" });
}

async function setDarkMode(page: Page, dark: boolean) {
    await openSettingsPanel(page);
    const toggle = page.getByLabel("Dark Mode");
    if ((await toggle.isChecked()) !== dark) {
        await toggle.click();
    }
    await closeSettings(page);
}

async function setMapStyle(page: Page, style: string) {
    await openSettingsPanel(page);
    const select = page.getByTestId("settings-map-style");
    if ((await select.inputValue()) !== style) {
        await select.selectOption(style);
    }
    await closeSettings(page);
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

async function cancelClearLocalData(page: Page) {
    await openSettingsPanel(page);
    await page.getByTestId("settings-clear-data").click();
    await page.getByTestId("clear-data-cancel").click();
    await page.getByTestId("clear-data-confirm").waitFor({ state: "detached" });
    await closeSettings(page);
}

async function clearLocalData(page: Page) {
    await openSettingsPanel(page);
    await page.getByTestId("settings-clear-data").click();
    await markReload(page);
    await page.getByTestId("clear-data-confirm").click();
    await waitForReload(page);
}

async function mockLocation(page: Page, mode: LocationMode) {
    await page.evaluate(({ mode, point }) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const scope = window as any;
        const watchers = new Set<(position: unknown) => void>();
        let current = {
            coords: { ...point, accuracy: 8 },
            timestamp: Date.now(),
        };
        const geo = {
            getCurrentPosition(
                success: (position: unknown) => void,
                error?: (reason: { code: number; message: string }) => void
            ) {
                if (mode === "denied") {
                    error?.({ code: 1, message: "denied" });
                    return;
                }
                if (mode === "delayed") {
                    scope.__resolveLocation = () => success(current);
                    return;
                }
                success(current);
            },
            watchPosition(success: (position: unknown) => void) {
                watchers.add(success);
                success(current);
                return watchers.size;
            },
            clearWatch() {},
        };
        scope.__geoMode = mode;
        scope.__emitLocation = (latitude: number, longitude: number) => {
            current = { coords: { latitude, longitude, accuracy: 8 }, timestamp: Date.now() };
            watchers.forEach((success) => success(current));
        };
        Object.defineProperty(navigator, "geolocation", {
            configurable: true,
            value: geo,
        });
    }, { mode, point: LOCATION_A });

    if (mode === "fixed" || mode === "moving") {
        await page.context().grantPermissions(["geolocation"]);
        await page.context().setGeolocation(LOCATION_A);
    }
}

async function resolveLocation(page: Page) {
    await page.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any).__resolveLocation?.();
    });
}

async function moveLocation(
    page: Page,
    at: { latitude: number; longitude: number }
) {
    await page.evaluate(({ latitude, longitude }) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any).__emitLocation?.(latitude, longitude);
    }, at);
    try {
        await page.context().setGeolocation(at);
    } catch {
        // The page-level watchers still receive the fix when permissions are off.
    }
}

async function openRadarPrompt(page: Page) {
    await openAsk(page);
    await page.getByTestId("ask-radar").click();
    await page
        .locator(`${PANEL}[data-panel-view="radar"], [data-testid="draft-replace"]`)
        .waitFor();
    if (await page.locator(`${PANEL}[data-panel-view="radar"]`).count()) {
        const mode = await page.evaluate(() => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            return (window as any).__geoMode as string | undefined;
        });
        if (mode === "fixed" || mode === "moving") {
            await page.getByTestId("radar-center-pin").waitFor();
        }
    }
}

async function resumeDraft(page: Page) {
    await page.getByTestId("draft-resume").click();
    await page
        .locator(
            `${PANEL}:is([data-panel-view="radar"], [data-panel-view="matching"], [data-panel-view="thermometer"])`
        )
        .waitFor();
}

async function openMatchingPrompt(page: Page) {
    await openAsk(page);
    await page.getByTestId("ask-matching").click();
    await page
        .locator(`${PANEL}[data-panel-view="matching"], [data-testid="draft-replace"]`)
        .waitFor();
}

async function discardSavedDraft(page: Page) {
    await page.getByTestId("draft-discard").click();
    await page.getByTestId("draft-banner").waitFor({ state: "detached" });
}

async function discardDraftAndStart(page: Page) {
    await page.getByTestId("draft-discard-and-start").click();
    await page
        .locator(
            `${PANEL}:is([data-panel-view="radar"], [data-panel-view="matching"], [data-panel-view="thermometer"])`
        )
        .waitFor();
}

async function discardRadarDraft(page: Page) {
    await page.getByTestId("radar-discard-draft").click();
    await page.locator(PANEL).waitFor({ state: "detached" });
}

async function closeSeekerPanel(page: Page) {
    await page.getByTestId("clue-panel-close").click();
    await page.locator(PANEL).waitFor({ state: "detached" });
}

async function setRadarRadius(
    page: Page,
    action: Extract<SeekerAction, { op: "setRadarRadius" }>
) {
    await openView(page, "radar");
    if (action.preset !== undefined) {
        await page
            .locator(
                `[data-testid="radar-radius-preset"][data-preset-miles="${action.preset}"]`
            )
            .click();
    } else if (action.custom !== undefined) {
        await page.getByTestId("radar-radius").fill(action.custom);
    }
}

async function selectRadarPreview(
    page: Page,
    answer: "keep" | "exclude"
) {
    await openView(page, "radar");
    await page.getByTestId(`radar-preview-${answer}`).click();
}

async function answerRadar(
    page: Page,
    answer: "keep" | "exclude"
) {
    await openView(page, "radar");
    await page
        .getByTestId(answer === "keep" ? "radar-save-inside" : "radar-save-outside")
        .click();
    await page.getByTestId("answer-summary").waitFor();
    await page.locator(PANEL).waitFor({ state: "detached" });
}

async function savePendingRadar(
    page: Page,
    action: Extract<SeekerAction, { op: "savePendingRadar" }>
) {
    await openViewNamed(page, "radar");
    const mode = await page.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return (window as any).__geoMode as string | undefined;
    });
    if (mode === "fixed" || mode === "moving") {
        await page.getByTestId("radar-center-pin").waitFor();
    } else {
        await pickRadarAt(page);
    }
    if ("preset" in action.radius) {
        await page
            .locator(
                `[data-testid="radar-radius-preset"][data-preset-miles="${action.radius.preset}"]`
            )
            .click();
    } else {
        await page.getByTestId("radar-radius").fill(action.radius.custom);
    }
    await page.getByTestId("radar-save-pending").click();
    await page.locator(PANEL).waitFor({ state: "detached" });
    await page.getByTestId("pending-indicator").waitFor();
}

async function savePendingMatching(page: Page, category: number) {
    if ((await panelView(page)) !== "matching") {
        await openViewNamed(page, "matching");
        await askMatchingCategory(page, category);
    } else {
        const current = await page
            .getByTestId("matching-panel")
            .getAttribute("data-category");
        if (current !== String(category)) await askMatchingCategory(page, category);
    }
    await page
        .locator('[data-testid="matching-selection-name"], [data-testid="matching-no-selection"]')
        .first()
        .waitFor();
    await page.getByTestId("matching-save-pending").click();
    await page.locator(PANEL).waitFor({ state: "detached" });
    await page.getByTestId("pending-indicator").waitFor();
}

async function setThermometerTarget(page: Page, preset: number) {
    await page
        .locator(`[data-testid="thermometer-target"][data-target-miles="${preset}"]`)
        .click();
}

async function startThermometerWalk(page: Page) {
    await page.waitForFunction(() =>
        document.querySelector<HTMLButtonElement>(
            '[data-testid="thermometer-start-walk"]'
        )?.disabled === false);
    await page.getByTestId("thermometer-start-walk").click();
    await page.getByTestId("thermometer-progress").waitFor();
}

async function confirmThermometerFinish(page: Page) {
    await page.waitForFunction(() =>
        document.querySelector<HTMLButtonElement>(
            '[data-testid="thermometer-confirm-finish"]'
        )?.disabled === false);
    await page.getByTestId("thermometer-confirm-finish").click();
    await page.getByTestId("thermometer-adjust-finish").waitFor();
}

async function setAsideThermometer(page: Page) {
    await page.getByTestId("thermometer-set-aside").click();
    await page.locator(PANEL).waitFor({ state: "detached" });
    await page.getByTestId("pending-indicator").waitFor();
}

async function openPendingFromMap(page: Page) {
    await page.getByTestId("pending-indicator").click();
    await page.locator(`${PANEL}[data-panel-view="clues"]`).waitFor();
}

async function openPending(page: Page, index: number) {
    await openClues(page);
    await page.getByTestId("pending-row").nth(index).getByTestId("pending-open").click();
    await page.locator(`${PANEL}[data-panel-view="pending"]`).waitFor();
}

async function answerPending(
    page: Page,
    action: Extract<SeekerAction, { op: "answerPending" }>
) {
    await openPending(page, action.index);
    await page.getByTestId(`pending-answer-${action.answer}`).click();
    await page.getByTestId("answer-summary").waitFor();
    await page.locator(PANEL).waitFor({ state: "detached" });
}

async function undoAnswer(page: Page) {
    // The clue log covers the brief result on a narrow screen; its conflict
    // banner exposes the same Undo while the result is still recent.
    const conflictUndo = page.getByTestId("clue-conflict-undo");
    if (await conflictUndo.count()) {
        await conflictUndo.click();
    } else {
        await page.getByTestId("answer-summary-undo").click();
    }
    await page.getByTestId("answer-summary").waitFor({ state: "detached" });
}

async function reviewConflict(page: Page) {
    const fromResult = page.getByTestId("answer-summary-review");
    if (await fromResult.count()) {
        await fromResult.click();
    } else {
        await page.getByTestId("conflict-review").click();
    }
    await page.locator(`${PANEL}[data-panel-view="clues"]`).waitFor();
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
            case "reverseClue":
                await reverseClue(page, action.index);
                break;
            case "expandClue":
                await expandClue(page, action.index);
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
            case "clickClueBoundary":
                await clickClueBoundary(page, action.index);
                break;
            case "clickHiddenBoundary":
                await clickHiddenBoundary(page, action.index);
                break;
            case "editClue":
                await openClueEditor(page, action.index);
                break;
            case "saveClueEdits":
                await saveClueEdits(page);
                break;
            case "cancelClueEdit":
                await cancelClueEdit(page);
                break;
            case "editThermometerTarget":
                await editThermometerTarget(page, action.preset);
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
                await setMapStyle(page, action.style);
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
            case "cancelClearLocalData":
                await cancelClearLocalData(page);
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
            case "matchingSearch":
                await matchingSearch(page, action.query);
                break;
            case "matchingClearSearch":
                await matchingClearSearch(page);
                break;
            case "answerLandmark":
                await answerLandmark(page, action.category);
                break;
            case "matchingPickAt":
                await matchingPickAt(page, action.at);
                break;
            case "matchingSelectPreview":
                await matchingSelectPreview(page, action.answer);
                break;
            case "matchingAnswer":
                await matchingAnswer(page, action.answer);
                break;
            case "matchingOverride":
                await matchingOverride(page, action.category, action.name);
                break;
            case "matchingUseNearest":
                await matchingUseNearest(page);
                break;
            case "matchingTapDistrict":
                await matchingTapDistrict(page, action.at);
                break;
            case "matchingPickGeo":
                await matchingPickGeo(page, action.at);
                break;
            case "zoomOut":
                await zoomOut(page, action.times);
                break;
            case "matchingConfirmCrosshair":
                await matchingConfirmCrosshair(page, action.drag);
                break;
            case "discardMatchingDraft":
                await discardMatchingDraft(page);
                break;
            case "toggleRemainingOverlay":
                await toggleRemainingOverlay(page);
                break;
            case "fitRemaining":
                await fitRemaining(page);
                break;
            case "mockLocation":
                await mockLocation(page, action.mode);
                break;
            case "resolveLocation":
                await resolveLocation(page);
                break;
            case "moveLocation":
                await moveLocation(page, action.at);
                break;
            case "openRadarPrompt":
                await openRadarPrompt(page);
                break;
            case "openMatchingPrompt":
                await openMatchingPrompt(page);
                break;
            case "resumeDraft":
                await resumeDraft(page);
                break;
            case "discardSavedDraft":
                await discardSavedDraft(page);
                break;
            case "discardDraftAndStart":
                await discardDraftAndStart(page);
                break;
            case "discardRadarDraft":
                await discardRadarDraft(page);
                break;
            case "closePanel":
                await closeSeekerPanel(page);
                break;
            case "setRadarRadius":
                await setRadarRadius(page, action);
                break;
            case "selectRadarPreview":
                await selectRadarPreview(page, action.answer);
                break;
            case "answerRadar":
                await answerRadar(page, action.answer);
                break;
            case "savePendingRadar":
                await savePendingRadar(page, action);
                break;
            case "savePendingMatching":
                await savePendingMatching(page, action.category);
                break;
            case "setThermometerTarget":
                await setThermometerTarget(page, action.preset);
                break;
            case "startThermometerWalk":
                await startThermometerWalk(page);
                break;
            case "confirmThermometerFinish":
                await confirmThermometerFinish(page);
                break;
            case "setAsideThermometer":
                await setAsideThermometer(page);
                break;
            case "openPendingFromMap":
                await openPendingFromMap(page);
                break;
            case "openPending":
                await openPending(page, action.index);
                break;
            case "answerPending":
                await answerPending(page, action);
                break;
            case "undoAnswer":
                await undoAnswer(page);
                break;
            case "reviewConflict":
                await reviewConflict(page);
                break;
            case "phoneConfirmCrosshair":
                await confirmCrosshair(page, action.drag);
                break;
        }
        await page.clock.fastForward(SAVE_DELAY_MS);
    },
    async observe({ page }) {
        await page.locator('[data-testid="remaining-percent"]').waitFor();
        const state = await page.evaluate(({ draftKey, walkKey }) => {
            const raw = localStorage.getItem("jetlag-helper-state");
            const saved = raw ? (JSON.parse(raw) as SavedState & { version: number }) : null;
            const preferencesRaw = localStorage.getItem("jetlag-helper-preferences");
            const preferences = preferencesRaw ? JSON.parse(preferencesRaw) : null;
            const draftRaw = localStorage.getItem(draftKey);
            const draft = draftRaw ? JSON.parse(draftRaw) : null;
            const walkRaw = localStorage.getItem(walkKey);
            const walk = walkRaw ? JSON.parse(walkRaw) : null;
            const summaryEl = document.querySelector('[data-testid="answer-summary"]');
            const previewRoot = document.querySelector('[data-testid="radar-outcomes"]');
            const previewShare = (answer: string) =>
                previewRoot
                    ?.querySelector(`[data-testid="radar-preview-${answer}"] strong`)
                    ?.textContent ?? null;
            const selectedPreview = previewRoot
                ?.querySelector('[data-testid^="radar-preview-"][aria-pressed="true"]')
                ?.getAttribute("data-testid")
                ?.replace("radar-preview-", "") ?? null;
            const matchingRoot = document.querySelector('[data-testid="matching-panel"]');
            const matchingPreviewRoot = document.querySelector('[data-testid="matching-outcomes"]');
            const matchingShare = (answer: string) =>
                matchingPreviewRoot
                    ?.querySelector(`[data-testid="matching-preview-${answer}"] strong`)
                    ?.textContent ?? null;
            const matchingSelected = matchingPreviewRoot
                ?.querySelector('[data-testid^="matching-preview-"][aria-pressed="true"]')
                ?.getAttribute("data-testid")
                ?.replace("matching-preview-", "") ?? null;
            const matchingCategory = matchingRoot?.getAttribute("data-category") ?? "";
            const matchingSearch = matchingRoot?.querySelector<HTMLInputElement>(
                '[data-testid="matching-category-search"]'
            );
            const matchingSearchStatus = matchingRoot?.querySelector<HTMLElement>(
                '[data-testid="matching-category-search-status"]'
            );
            const matchingSearchClear = matchingRoot?.querySelector<HTMLButtonElement>(
                '[data-testid="matching-category-search-clear"]'
            );
            const matchingCategoryButtons = Array.from(
                matchingRoot?.querySelectorAll<HTMLButtonElement>(
                    '[data-testid="matching-category"]'
                ) ?? []
            );
            const matchingSearchStatusText =
                matchingSearchStatus?.textContent?.replace(/\s+/g, " ").trim() || null;
            const matchingSearchRect = matchingSearch?.getBoundingClientRect();
            const matchingSearchClearRect = matchingSearchClear?.getBoundingClientRect();
            const matchingSearchAccessibleName = matchingSearch
                ? matchingSearch.getAttribute("aria-label") ||
                  matchingSearch.labels?.[0]?.textContent?.replace(/\s+/g, " ").trim() ||
                  matchingSearch.getAttribute("placeholder") ||
                  null
                : null;
            const matchingSearchReachable = Boolean(
                matchingSearch &&
                    matchingSearchRect &&
                    (() => {
                        const hit = document.elementFromPoint(
                            matchingSearchRect.left + matchingSearchRect.width / 2,
                            matchingSearchRect.top + matchingSearchRect.height / 2
                        );
                        return hit === matchingSearch || Boolean(hit && matchingSearch.contains(hit));
                    })()
            );
            const rows = Array.from(document.querySelectorAll('[data-testid="clue-row"]')).map(
                (row) => {
                    const time = row.querySelector<HTMLTimeElement>(
                        '[data-testid="clue-time"]'
                    );
                    return {
                        id: row.getAttribute("data-clue-id"),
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
                        conflicting: row.getAttribute("data-conflicting") === "true",
                        timestamp: time?.textContent?.replace(/\s+/g, " ").trim() ?? null,
                        timestampIso: time?.getAttribute("datetime") ?? null,
                        impact:
                            row.querySelector('[data-testid="clue-impact"]')
                                ?.textContent?.replace(/\s+/g, " ").trim() ?? null,
                        remaining:
                            row.querySelector('[data-testid="clue-remaining-after"]')
                                ?.textContent?.replace(/\s+/g, " ").trim() ?? null,
                        details:
                            row.querySelector('[data-testid="clue-details"]')
                                ?.textContent?.replace(/\s+/g, " ").trim() ?? null,
                        expanded:
                            row
                                .querySelector('[data-testid="clue-expand"]')
                                ?.getAttribute("aria-expanded") === "true",
                    };
                }
            );
            const pendingRows = Array.from(
                document.querySelectorAll('[data-testid="pending-row"]')
            ).map((row) => ({
                id: row.getAttribute("data-pending-id"),
                kind: row.getAttribute("data-pending-kind"),
                label:
                    row.querySelector('[data-testid="pending-label"]')
                        ?.textContent?.replace(/\s+/g, " ").trim() ?? null,
                detail:
                    row.querySelector('[data-testid="pending-detail"]')
                        ?.textContent?.replace(/\s+/g, " ").trim() ?? null,
            }));
            const pendingIndicator = document.querySelector(
                '[data-testid="pending-indicator"]'
            );
            const pendingPanel = document.querySelector('[data-testid="pending-panel"]');
            return {
                saved,
                preferences,
                archivesRaw: localStorage.getItem("jetlag-helper-archives"),
                draft,
                rows,
                pendingRows,
                pendingIndicator: pendingIndicator
                    ? {
                          count: Number(pendingIndicator.getAttribute("data-pending-count")),
                          text:
                              pendingIndicator.textContent
                                  ?.replace(/\s+/g, " ").trim() ?? "",
                      }
                    : null,
                pendingPanel: pendingPanel
                    ? {
                          kind: pendingPanel.getAttribute("data-pending-kind"),
                          detail:
                              pendingPanel
                                  .querySelector('[data-testid="pending-panel-detail"]')
                                  ?.textContent?.replace(/\s+/g, " ").trim() ?? null,
                          answers: ["keep", "exclude"].map((answer) =>
                              pendingPanel
                                  .querySelector(`[data-testid="pending-answer-${answer}"] strong`)
                                  ?.textContent?.replace(/\s+/g, " ").trim() ?? ""
                          ),
                      }
                    : null,
                pendingGeometry:
                    document
                        .querySelector("[data-pending-question]")
                        ?.getAttribute("data-pending-question") ?? null,
                walk,
                summary: summaryEl
                    ? {
                          answer: summaryEl.getAttribute("data-answer"),
                          conflict: summaryEl.getAttribute("data-conflict") === "true",
                          impact:
                              summaryEl.querySelector('[data-testid="answer-summary-impact"]')
                                  ?.textContent ?? null,
                          remaining:
                              summaryEl.querySelector('[data-testid="answer-summary-remaining"]')
                                  ?.textContent ?? null,
                      }
                    : null,
                preview: previewRoot
                    ? {
                          keep: previewShare("keep"),
                          exclude: previewShare("exclude"),
                          selected: selectedPreview,
                      }
                    : null,
                matching: matchingRoot
                    ? {
                          category:
                              matchingCategory === "" ? null : Number(matchingCategory),
                          name:
                              matchingRoot
                                  .querySelector('[data-testid="matching-selection-name"]')
                                  ?.textContent ?? null,
                          distance:
                              matchingRoot
                                  .querySelector('[data-testid="matching-selection-distance"]')
                                  ?.textContent ?? null,
                          anchor: matchingRoot.getAttribute("data-anchor") || null,
                          overridden:
                              matchingRoot.getAttribute("data-overridden") === "true",
                          isDistrict:
                              matchingRoot.getAttribute("data-district") === "true",
                          sourceKey: matchingRoot.getAttribute("data-selection") || null,
                          canAnswer: Boolean(
                              matchingRoot.querySelector<HTMLButtonElement>(
                                  '[data-testid="matching-save-keep"]:not([disabled])'
                              )
                          ),
                          preview: matchingPreviewRoot
                              ? {
                                    keep: matchingShare("keep"),
                                    exclude: matchingShare("exclude"),
                                    selected: matchingSelected,
                                }
                              : null,
                          locationStatus:
                              matchingRoot
                                  .querySelector('[data-testid="matching-location-status"]')
                                  ?.getAttribute("data-status") ?? null,
                          search: {
                              present: Boolean(matchingSearch),
                              query: matchingSearch?.value ?? null,
                              accessibleName: matchingSearchAccessibleName,
                              inputType: matchingSearch?.getAttribute("type") ?? null,
                              statusRole:
                                  matchingSearchStatus?.getAttribute("role") ?? null,
                              statusLive:
                                  matchingSearchStatus?.getAttribute("aria-live") ?? null,
                              statusText: matchingSearchStatusText,
                              clearPresent: Boolean(matchingSearchClear),
                              visibleCategories: matchingCategoryButtons.map((button) =>
                                  Number(button.getAttribute("data-category"))
                              ),
                              visibleLabels: matchingCategoryButtons.map(
                                  (button) =>
                                      button.textContent?.replace(/\s+/g, " ").trim() ?? ""
                              ),
                              noMatches: /\bno categories match\b/i.test(
                                  matchingSearchStatusText ?? ""
                              ),
                              inputHeight: matchingSearchRect?.height ?? null,
                              inputReachable: matchingSearchReachable,
                              clearHeight: matchingSearchClearRect?.height ?? null,
                          },
                      }
                    : null,
                panel:
                    document
                        .querySelector('[data-testid="clue-panel-body"]')
                        ?.getAttribute("data-panel-view") ?? null,
                conflict:
                    Boolean(document.querySelector('[data-testid="clue-conflict"]')) ||
                    document
                        .querySelector('[data-testid="remaining-percent"]')
                        ?.getAttribute("data-conflict") === "true",
                locationStatus:
                    document
                        .querySelector('[data-testid="radar-location-status"]')
                        ?.getAttribute("data-status") ?? null,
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
                conflictDetail:
                    document
                        .querySelector('[data-testid="clue-conflict"]')
                        ?.textContent?.replace(/\s+/g, " ").trim() ?? null,
                reviewAvailable:
                    Boolean(document.querySelector('[data-testid="answer-summary-review"]')) ||
                    Boolean(document.querySelector('[data-testid="conflict-review"]')),
            };
        }, { draftKey: DRAFT_STORAGE_KEY, walkKey: ACTIVE_WALK_STORAGE_KEY });

        const clues = state.saved?.clues ?? [];
        const pending = (state.saved?.pendingQuestions ?? []) as PendingQuestion[];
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
            const mapStyleApplied =
                layerRoot?.getAttribute("data-map-style") ?? null;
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
            const radarSave = document.querySelector<HTMLButtonElement>(
                '[data-testid="radar-save-inside"]'
            );
            return {
                askHint: Boolean(hint),
                radarSaveDisabled: radarSave ? radarSave.disabled : false,
                radarRadiusError:
                    document.querySelector('[data-testid="radar-radius-error"]')
                        ?.textContent ?? null,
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
                zapperOffered: Boolean(
                    document.querySelector('[data-testid="settings-panel"]')
                        ?.textContent?.includes("Zapper")
                ),
                settingsGroups: {
                    appearance: Boolean(document.querySelector('[data-testid="settings-appearance"]')),
                    game: Boolean(document.querySelector('[data-testid="settings-game"]')),
                    data: Boolean(document.querySelector('[data-testid="settings-data"]')),
                },
                archives: Array.from(document.querySelectorAll('[data-testid="archive-row"]')).map(
                    (row) => ({
                        clueCount: Number(row.getAttribute("data-clue-count")),
                        remaining: row.getAttribute("data-remaining"),
                        remainingConflict:
                            row.getAttribute("data-remaining-conflict") === "true",
                        date: row.getAttribute("data-started-at"),
                        details:
                            row.querySelector('[data-testid="archive-details"]')
                                ?.textContent?.replace(/\s+/g, " ").trim() ?? null,
                    })
                ),
                draftPrompt: Boolean(document.querySelector('[data-testid="draft-replace"]')),
                draftBanner: Boolean(document.querySelector('[data-testid="draft-banner"]')),
                crosshair: Boolean(document.querySelector('[data-testid="radar-crosshair"]')),
                confirmCrosshair: Boolean(
                    document.querySelector('[data-testid="radar-confirm-crosshair"]')
                ),
                visibleLayers,
                markerColors,
                mapStyleApplied,
                clueBoundariesDrawn:
                    layerRoot?.getAttribute("data-clue-boundaries") === "on",
                inspectedClue:
                    document
                        .querySelector("[data-inspected-clue]")
                        ?.getAttribute("data-inspected-clue") || null,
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
            clues: clues.length,
            activeClues,
            ids: clues.map((clue) => clue.id),
            labels: clues.map((clue) => clue.label),
            kinds: clues.map((clue) => clue.kind),
            matchingMetadata: clues.map((clue) =>
                clue.kind === "matching" ? clue.matching ?? null : null
            ),
            thermometerMetadata: clues.map((clue) =>
                clue.kind === "thermometer" ? clue.thermometer ?? null : null
            ),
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
            conflictDetail: state.conflictDetail,
            reviewAvailable: state.reviewAvailable,
            panel: state.panel,
            rows: state.rows,
            inspectedClue: mapUi.inspectedClue,
            remainingOverlay: await waitForRemainingOverlay(page, expectedOverlay),
            remainingText: state.remainingText,
            remainingFitEnabled: state.remainingFitEnabled,
            view: state.preferences?.viewState ?? state.saved?.viewState ?? null,
            overlayVisible,
            isDarkMode: state.preferences?.isDarkMode ?? false,
            mapStyle: state.preferences?.mapStyle ?? null,
            mapStyleApplied: mapUi.mapStyleApplied,
            savedVersion: state.saved?.version ?? null,
            savedArchives: state.archivesRaw
                ? (JSON.parse(state.archivesRaw) as GameArchiveSnapshot[]).map((archive) => ({
                    clueCount: archive.clueCount,
                    remainingFraction: archive.remainingFraction,
                }))
                : [],
            draft: state.draft as QuestionDraft | null,
            pending: {
                count: pending.length,
                ids: pending.map(({ id }) => id),
                kinds: pending.map(({ question }) => question.kind),
                labels: pending.map(({ question }) => question.label),
                askedAt: pending.map(({ askedAt }) => askedAt),
                centers: pending.map(({ question }) =>
                    question.kind === "radar"
                        ? question.center
                        : question.location?.point ?? null
                ),
                radii: pending.flatMap(({ question }) =>
                    question.kind === "radar" ? [question.radiusMiles] : []
                ),
            },
            pendingRows: state.pendingRows,
            pendingIndicator: state.pendingIndicator,
            pendingPanel: state.pendingPanel,
            pendingGeometry: state.pendingGeometry,
            activeWalk: state.walk as ActiveWalk | null,
            locationStatus: state.locationStatus,
            ...mapUi,
            landmarkLayers: state.preferences?.landmarkLayers ?? [],
            clueBoundariesVisible: state.preferences?.clueBoundariesVisible ?? true,
            preview: state.preview
                ? {
                      keep: percentValue(state.preview.keep),
                      exclude: percentValue(state.preview.exclude),
                      selected: state.preview.selected,
                  }
                : null,
            matching: state.matching
                ? {
                      ...state.matching,
                      preview: state.matching.preview
                          ? {
                                keep: percentValue(state.matching.preview.keep),
                                exclude: percentValue(state.matching.preview.exclude),
                                selected: state.matching.preview.selected,
                            }
                          : null,
                  }
                : null,
            summary: state.summary
                ? {
                      ...state.summary,
                      impactPercent: percentValue(state.summary.impact),
                      remainingPercent: percentValue(state.summary.remaining),
                  }
                : null,
        };
    },
    close: ({ browser }) => browser.close(),
});

export { SECOND_RADAR_POINT, THIRD_RADAR_POINT };
