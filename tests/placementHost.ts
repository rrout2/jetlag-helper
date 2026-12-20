import { host } from "@anomaly/tear/mbt";
import type { Browser, Page } from "playwright-core";

import { LANDMARK_LAYERS } from "../src/consts/mapLayers";
import { DRAFT_STORAGE_KEY, type QuestionDraft } from "../src/utils/questionDraft";
import {
    configureGeolocation,
    emitGeolocation,
    openDeployedUrl,
    readExchange,
    resolveGeolocation,
    setClipboardMode,
    setHandoffMode,
    type ClipboardMode,
    type ExchangeSnapshot,
    type GeolocationMode,
    type HandoffMode,
} from "./exchangeHarness";
import { SAVE_DELAY_MS, launchPage } from "./thermometerHost";

export type PlacementKind = "radar" | "matching" | "thermometer";

export type PlacementAction =
    | { op: "setViewport"; width: number; height: number }
    | {
          op: "mockLocation";
          mode: GeolocationMode;
          at?: { latitude: number; longitude: number };
          accuracy?: number;
      }
    | { op: "resolveLocation"; at?: { latitude: number; longitude: number } }
    | { op: "moveLocation"; at: { latitude: number; longitude: number } }
    | { op: "openUrl"; url: string }
    | { op: "setHandoff"; mode: HandoffMode }
    | { op: "setClipboard"; mode: ClipboardMode }
    | { op: "createPendingRadar" }
    | { op: "beginPlacement"; kind: PlacementKind; endpoint?: "start" | "finish"; category?: number }
    | { op: "dragMap"; dx: number; dy: number }
    | { op: "confirm"; kind: PlacementKind }
    | { op: "cancel"; kind: PlacementKind };

type Rect = { left: number; top: number; right: number; bottom: number; width: number; height: number };

type ButtonState = Rect & { testId: string; hit: boolean };

type GeoPoint = { longitude: number; latitude: number };

export type PlacementSnapshot = {
    panel: string | null;
    collapsed: boolean;
    panelRect: Rect | null;
    navRect: Rect | null;
    pendingRect: Rect | null;
    viewport: { width: number; height: number };
    draft: QuestionDraft | null;
    crosshair: Rect | null;
    crosshairOverlaps: string[];
    reticleGeo: GeoPoint | null;
    buttons: ButtonState[];
    radarPinRect: Rect | null;
    thermometerStartRect: Rect | null;
    thermometerFinishRect: Rect | null;
    mapView: { longitude: number; latitude: number; zoom?: number } | null;
    /** Deployed URL, handoff/clipboard captures and controlled geolocation state. */
    exchange: ExchangeSnapshot;
};

const PANEL = '[data-testid="clue-panel-body"]';
const RADAR_FORM = '[data-testid="radar-form"]';
const MATCHING_PANEL = '[data-testid="matching-panel"]';
const THERMOMETER_PANEL = '[data-testid="thermometer-panel"]';
const FINISH_STEPS = ["actions", "share", "manual", "confirm"];
const GPS_POINT = { latitude: 37.7749, longitude: -122.4194 };

async function guidedStep(page: Page, rootSelector: string): Promise<string | null> {
    if (!(await page.locator(rootSelector).count())) return null;
    return page.locator(rootSelector).getAttribute("data-guided-step");
}

async function waitGuidedStep(page: Page, rootSelector: string, step: string) {
    await page.locator(`${rootSelector}[data-guided-step="${step}"]`).waitFor();
}

async function waitGuidedStepChange(
    page: Page,
    rootSelector: string,
    previous: string | null
) {
    await page.waitForFunction(([selector, oldStep]) => {
        const root = document.querySelector(selector);
        return Boolean(root && root.getAttribute("data-guided-step") !== oldStep);
    }, [rootSelector, previous]);
}

async function clickWhenEnabled(page: Page, testId: string) {
    await page.waitForFunction((id) => {
        const button = document.querySelector(
            `[data-testid="${id}"]`
        ) as HTMLButtonElement | null;
        return Boolean(button && !button.disabled);
    }, testId);
    await page.getByTestId(testId).click();
}

async function backToPreview(page: Page, rootSelector: string) {
    for (let attempt = 0; attempt < 8; attempt++) {
        const step = await guidedStep(page, rootSelector);
        if (step === "preview") return;
        if (!step || !FINISH_STEPS.includes(step)) return;
        const back = page.locator(`${rootSelector} button[aria-label^="Back to "]`);
        if (!(await back.count())) break;
        await back.first().click();
        await waitGuidedStepChange(page, rootSelector, step);
    }
    throw new Error(`Could not return ${rootSelector} to preview.`);
}

async function chooseMatchingCategory(page: Page, category: number) {
    const button = page.locator(
        `[data-testid="matching-category"][data-category="${category}"]`
    );
    if (!(await button.count())) {
        const label = LANDMARK_LAYERS.find((item) => item.value === category)?.label;
        if (!label) throw new Error(`No matching category label for ${category}.`);
        await page.getByTestId("matching-category-search").fill(label);
        await button.waitFor();
    }
    await button.click();
    await waitGuidedStep(page, MATCHING_PANEL, "selection");
}

async function ensureMatchingSelection(page: Page, category: number) {
    let step = await guidedStep(page, MATCHING_PANEL);
    if (step && FINISH_STEPS.includes(step)) {
        await backToPreview(page, MATCHING_PANEL);
        step = await guidedStep(page, MATCHING_PANEL);
    }
    if (step === "category") {
        await chooseMatchingCategory(page, category);
        return;
    }
    const currentCategory = await page
        .locator(MATCHING_PANEL)
        .getAttribute("data-category");
    if (currentCategory !== String(category)) {
        await page.locator(`${MATCHING_PANEL} button[aria-label="Edit Category"]`).click();
        await waitGuidedStep(page, MATCHING_PANEL, "category");
        await chooseMatchingCategory(page, category);
        return;
    }
    if (step === "preview") {
        const isDistrict = (await page.locator(MATCHING_PANEL).getAttribute("data-district")) === "true";
        const label = isDistrict ? "District" : "Landmark";
        await page.locator(`${MATCHING_PANEL} button[aria-label="Edit ${label}"]`).click();
        await waitGuidedStep(page, MATCHING_PANEL, "selection");
        return;
    }
    if (step !== "selection") {
        throw new Error(`Cannot reach Matching selection from ${step}.`);
    }
}

async function ensureRadarOrigin(page: Page) {
    let step = await guidedStep(page, RADAR_FORM);
    if (step === "radius") {
        await clickWhenEnabled(page, "radar-radius-continue");
        await waitGuidedStep(page, RADAR_FORM, "origin");
        return;
    }
    if (step === "origin") return;
    if (step && FINISH_STEPS.includes(step)) {
        await backToPreview(page, RADAR_FORM);
        step = await guidedStep(page, RADAR_FORM);
    }
    if (step === "preview") {
        await page.locator(`${RADAR_FORM} button[aria-label="Edit Origin"]`).click();
        await waitGuidedStep(page, RADAR_FORM, "origin");
        return;
    }
    throw new Error(`Cannot reach Radar origin from ${step}.`);
}

async function ensureThermometerEndpointStep(page: Page, endpoint: "start" | "finish") {
    let step = await guidedStep(page, THERMOMETER_PANEL);
    if (step && FINISH_STEPS.includes(step)) {
        await backToPreview(page, THERMOMETER_PANEL);
        step = await guidedStep(page, THERMOMETER_PANEL);
    }
    if (step === "distance") {
        await clickWhenEnabled(page, "thermometer-distance-continue");
        await waitGuidedStep(page, THERMOMETER_PANEL, "start");
        step = "start";
    }
    if (endpoint === "start") {
        if (step === "start") return;
        if (step === "finish" || step === "preview") {
            await page.locator(`${THERMOMETER_PANEL} button[aria-label="Edit Start"]`).click();
            await waitGuidedStep(page, THERMOMETER_PANEL, "start");
            return;
        }
        throw new Error(`Cannot reach Thermometer start from ${step}.`);
    }
    if (step === "start") {
        await clickWhenEnabled(page, "thermometer-confirm-start");
        await waitGuidedStep(page, THERMOMETER_PANEL, "finish");
        return;
    }
    if (step === "finish") return;
    if (step === "preview") {
        await page.locator(`${THERMOMETER_PANEL} button[aria-label="Edit Finish"]`).click();
        await waitGuidedStep(page, THERMOMETER_PANEL, "finish");
        return;
    }
    throw new Error(`Cannot reach Thermometer finish from ${step}.`);
}

async function mockLocation(
    page: Page,
    action: Extract<PlacementAction, { op: "mockLocation" }>
) {
    const point = action.at ?? GPS_POINT;
    await configureGeolocation(page, {
        mode: action.mode,
        point,
        accuracy: action.accuracy,
    });
    if (action.mode === "fixed" || action.mode === "moving" || action.mode === "fresh") {
        await page.context().grantPermissions(["geolocation"]);
        await page.context().setGeolocation(point);
    }
}

async function resolveLocation(
    page: Page,
    action: Extract<PlacementAction, { op: "resolveLocation" }>
) {
    await resolveGeolocation(page, action.at);
}

async function moveLocation(
    page: Page,
    at: { latitude: number; longitude: number }
) {
    await emitGeolocation(page, at);
    try {
        await page.context().setGeolocation(at);
    } catch {
        // The page-level watchers still receive the fix when permissions are off.
    }
}

async function panelView(page: Page): Promise<string | null> {
    return page.evaluate((selector) =>
        document.querySelector(selector)?.getAttribute("data-panel-view") ?? null, PANEL);
}

async function openAskQuestion(page: Page, kind: PlacementKind) {
    const currentView = await panelView(page);
    if (currentView !== "ask") {
        // On phones the idle map dock hides while a question panel is open, so
        // return to the map before choosing another question type.
        if (currentView !== null) {
            await page.getByTestId("clue-panel-close").click();
            await page.locator(PANEL).waitFor({ state: "detached" });
        }
        await page.getByTestId("nav-ask").click();
        await page.locator(`${PANEL}[data-panel-view="ask"]`).waitFor();
    }
    await page.getByTestId(`ask-${kind}`).click();
    const replace = page.getByTestId("draft-discard-and-start");
    const view = page.locator(`${PANEL}[data-panel-view="${kind}"]`);
    await Promise.race([
        view.waitFor(),
        replace.waitFor(),
    ]);
    if (await replace.count()) {
        await replace.click();
        await view.waitFor();
    }
}

async function createPendingRadar(page: Page) {
    await openAskQuestion(page, "radar");
    await waitGuidedStep(page, RADAR_FORM, "radius");
    await page
        .locator('[data-testid="radar-radius-preset"][data-preset-miles="1"]')
        .click();
    await waitGuidedStep(page, RADAR_FORM, "origin");
    await page.getByTestId("radar-center-pin").waitFor();
    await clickWhenEnabled(page, "radar-confirm-center");
    await waitGuidedStep(page, RADAR_FORM, "preview");
    await clickWhenEnabled(page, "guided-preview-continue");
    await waitGuidedStep(page, RADAR_FORM, "actions");
    await clickWhenEnabled(page, "radar-save-pending");
    await page.locator(PANEL).waitFor({ state: "detached" });
    await page.getByTestId("pending-indicator").waitFor();
}

async function beginPlacement(
    page: Page,
    action: Extract<PlacementAction, { op: "beginPlacement" }>
) {
    if ((await panelView(page)) !== action.kind) {
        await openAskQuestion(page, action.kind);
    }
    if (action.kind === "radar") {
        await ensureRadarOrigin(page);
        await page.getByTestId("radar-center-pin").waitFor();
        await page.getByTestId("radar-pick-map").click();
        await page.getByTestId("radar-crosshair").waitFor();
        await page.getByTestId("radar-confirm-crosshair").waitFor();
        await page.getByTestId("radar-cancel-pick").waitFor();
    } else if (action.kind === "matching") {
        if (action.category === undefined) {
            throw new Error("Matching placement needs a category.");
        }
        await ensureMatchingSelection(page, action.category);
        await page.getByTestId("matching-pick-map").click();
        await page.getByTestId("radar-crosshair").waitFor();
        await page.getByTestId("matching-confirm-crosshair").waitFor();
        await page.getByTestId("matching-cancel-pick").waitFor();
    } else {
        const endpoint = action.endpoint ?? "start";
        await ensureThermometerEndpointStep(page, endpoint);
        await page.getByTestId(`thermometer-place-${endpoint}`).click();
        await page.getByTestId("thermometer-crosshair").waitFor();
        await page.getByTestId("thermometer-confirm-crosshair").waitFor();
        await page.getByTestId("thermometer-cancel-pick").waitFor();
    }
}

async function dragMap(page: Page, dx: number, dy: number) {
    const geometry = await page.evaluate(() => {
        const crosshair = document.querySelector('[data-testid$="-crosshair"]')
            ?.getBoundingClientRect();
        return crosshair
            ? {
                  x: crosshair.left + crosshair.width / 2,
                  y: crosshair.top + crosshair.height / 2,
              }
            : { x: innerWidth / 2, y: innerHeight / 3 };
    });
    const startX = Math.max(20, Math.min(geometry.x - 40, (await page.viewportSize())!.width - 20));
    const startY = geometry.y;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + dx, startY + dy, { steps: 8 });
    await page.mouse.up();
    await page.clock.fastForward(1_000);
}

async function finishPlacement(page: Page, kind: PlacementKind, confirm: boolean) {
    const selector = confirm
        ? `[data-testid="${kind}-confirm-crosshair"]`
        : `[data-testid="${kind}-cancel-pick"]`;
    const previousStep = confirm && kind === "thermometer"
        ? await guidedStep(page, THERMOMETER_PANEL)
        : null;
    await page.locator(selector).click();
    await page.locator('[data-testid="placement-bar"]').waitFor({ state: "detached" });
    await page.locator('[data-testid$="-crosshair"]').waitFor({ state: "detached" });
    const viewSelector = kind === "matching" ? "matching-panel" : `${kind}-form`;
    await page.locator(`[data-testid="${kind === "thermometer" ? "thermometer-panel" : viewSelector}"]`).waitFor();
    if (previousStep !== null) {
        await waitGuidedStepChange(page, THERMOMETER_PANEL, previousStep);
    }
}

export const placement = host<
    { browser: Browser; page: Page },
    PlacementAction,
    null,
    PlacementSnapshot
>({
    open: () => launchPage(),
    async act({ page }, action) {
        switch (action.op) {
            case "setViewport":
                await page.setViewportSize({ width: action.width, height: action.height });
                break;
            case "mockLocation":
                await mockLocation(page, action);
                break;
            case "resolveLocation":
                await resolveLocation(page, action);
                break;
            case "moveLocation":
                await moveLocation(page, action.at);
                break;
            case "openUrl":
                await openDeployedUrl(page, action.url);
                break;
            case "setHandoff":
                await setHandoffMode(page, action.mode);
                break;
            case "setClipboard":
                await setClipboardMode(page, action.mode);
                break;
            case "createPendingRadar":
                await createPendingRadar(page);
                break;
            case "beginPlacement":
                await beginPlacement(page, action);
                break;
            case "dragMap":
                await dragMap(page, action.dx, action.dy);
                break;
            case "confirm":
                await finishPlacement(page, action.kind, true);
                break;
            case "cancel":
                await finishPlacement(page, action.kind, false);
                break;
        }
        await page.clock.fastForward(SAVE_DELAY_MS);
    },
    async observe({ page }) {
        const exchange = await readExchange(page);
        const snapshot = await page.evaluate(({ draftKey, uiSelectors }) => {
            const rectOf = (element: Element | null): Rect | null => {
                if (!element) return null;
                const rect = element.getBoundingClientRect();
                if (rect.width === 0 && rect.height === 0) return null;
                return {
                    left: rect.left,
                    top: rect.top,
                    right: rect.right,
                    bottom: rect.bottom,
                    width: rect.width,
                    height: rect.height,
                };
            };
            const overlaps = (a: Rect, b: Rect) =>
                a.left < b.right &&
                a.right > b.left &&
                a.top < b.bottom &&
                a.bottom > b.top;
            const panel = document.querySelector('[data-testid="clue-panel-body"]');
            const panelRect = rectOf(panel);
            const navRect = rectOf(document.querySelector('nav[aria-label="Seeker map"]'));
            const pendingRect = rectOf(document.querySelector('[data-testid="pending-indicator"]'));
            const crosshair = document.querySelector('[data-testid$="-crosshair"]');
            const crosshairRect = rectOf(crosshair);
            const crosshairOverlaps = crosshairRect
                ? uiSelectors.filter((selector) => {
                      const element = document.querySelector(selector);
                      if (!element || element === crosshair) return false;
                      const rect = rectOf(element);
                      if (!rect) return false;
                      return overlaps(crosshairRect, rect);
                  })
                : [];
            const buttonIds = [
                "radar-confirm-crosshair",
                "radar-cancel-pick",
                "matching-confirm-crosshair",
                "matching-cancel-pick",
                "thermometer-confirm-crosshair",
                "thermometer-cancel-pick",
            ];
            const buttons = buttonIds.flatMap((testId) => {
                const element = document.querySelector<HTMLElement>(
                    `[data-testid="${testId}"]`
                );
                if (!element) return [];
                const rect = rectOf(element);
                if (!rect) return [];
                const x = rect.left + rect.width / 2;
                const y = rect.top + rect.height / 2;
                const hit = document.elementFromPoint(x, y);
                return [{
                    testId,
                    ...rect,
                    hit: Boolean(hit && (hit === element || element.contains(hit))),
                }];
            });
            const draftRaw = localStorage.getItem(draftKey);
            const preferencesRaw = localStorage.getItem("jetlag-helper-preferences");
            const preferences = preferencesRaw
                ? (JSON.parse(preferencesRaw) as {
                      viewState?: { longitude: number; latitude: number; zoom?: number };
                  })
                : null;
            const viewport = { width: innerWidth, height: innerHeight };
            const center = crosshairRect
                ? {
                      x: crosshairRect.left + crosshairRect.width / 2,
                      y: crosshairRect.top + crosshairRect.height / 2,
                  }
                : null;
            let reticleGeo: GeoPoint | null = null;
            if (center && preferences?.viewState) {
                const view = preferences.viewState;
                const zoom = view.zoom ?? 12;
                const scale = 512 * 2 ** zoom;
                const latToY = (latitude: number) => {
                    const sine = Math.sin((latitude * Math.PI) / 180);
                    return (0.5 -
                        Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * scale;
                };
                const centerX = ((view.longitude + 180) / 360) * scale;
                const centerY = latToY(view.latitude);
                const targetX = centerX + (center.x - viewport.width / 2);
                const targetY = centerY + (center.y - viewport.height / 2);
                const longitude = (targetX / scale) * 360 - 180;
                const n = Math.PI - (2 * Math.PI * targetY) / scale;
                const latitude =
                    (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
                reticleGeo = { longitude, latitude };
            }
            return {
                panel: panel?.getAttribute("data-panel-view") ?? null,
                collapsed: panel?.getAttribute("data-collapsed") === "true",
                panelRect,
                navRect,
                pendingRect,
                viewport,
                draft: draftRaw ? JSON.parse(draftRaw) : null,
                crosshair: crosshairRect,
                crosshairOverlaps,
                reticleGeo,
                buttons,
                radarPinRect: rectOf(document.querySelector('[data-testid="radar-center-pin"]')),
                thermometerStartRect: rectOf(
                    document.querySelector('[data-testid="thermometer-start-pin"]')
                ),
                thermometerFinishRect: rectOf(
                    document.querySelector('[data-testid="thermometer-finish-pin"]')
                ),
                mapView: preferences?.viewState ?? null,
            };
        }, {
            draftKey: DRAFT_STORAGE_KEY,
            uiSelectors: [
                '[data-testid="clue-panel-body"]',
                'nav[aria-label="Seeker map"]',
                '[data-testid="pending-indicator"]',
                '[data-testid="remaining-percent"]',
                'button[aria-label="Map settings"]',
                ".mapboxgl-ctrl-geolocate",
                ".mapboxgl-ctrl-zoom-in",
                ".mapboxgl-ctrl-zoom-out",
                '[data-testid="radar-center-pin"]',
                '[data-testid="thermometer-start-pin"]',
                '[data-testid="thermometer-finish-pin"]',
            ],
        });
        return { ...snapshot, exchange };
    },
    close: ({ browser }) => browser.close(),
});

