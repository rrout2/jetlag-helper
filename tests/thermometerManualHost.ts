import { host } from "@anomaly/tear/mbt";
import type { Browser, Page } from "playwright-core";

import type { SavedState } from "../src/utils/saveState";
import { DRAFT_STORAGE_KEY, type QuestionDraft } from "../src/utils/questionDraft";
import { ACTIVE_WALK_STORAGE_KEY } from "../src/utils/liveWalk";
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

export type ManualThermometerAction =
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
    | { op: "openThermometer" }
    | { op: "openRadar" }
    | { op: "createRadarDraft" }
    | { op: "resume" }
    | { op: "discardAndStart" }
    | { op: "startWalk" }
    | { op: "confirmFinish" }
    | { op: "adjustFinish" }
    | { op: "cancelWalk" }
    | { op: "setAside" }
    | { op: "setTargetPreset"; miles: number }
    | { op: "setTargetCustom"; miles: string }
    | { op: "placeStart"; at?: { x: number; y: number } }
    | { op: "placeFinish"; at?: { x: number; y: number } }
    | { op: "placeFinishAtStart" }
    | { op: "selectPreview"; answer: "keep" | "exclude" }
    | { op: "answer"; answer: "keep" | "exclude" }
    | { op: "undo" }
    | { op: "collapse" }
    | { op: "reopen" }
    | { op: "close" }
    | { op: "reload" }
    | { op: "discard" }
    | { op: "phone" }
    | { op: "phoneBeginPlace"; endpoint: "start" | "finish" }
    | {
          op: "phoneConfirm";
          endpoint: "start" | "finish";
          drag?: { dx: number; dy: number };
      };

export type ManualThermometerSnapshot = {
    panel: string | null;
    collapsed: boolean;
    panelRect: { left: number; top: number; right: number; bottom: number } | null;
    viewport: { width: number; height: number };
    draft: QuestionDraft | null;
    walk: {
        start: { longitude: number; latitude: number };
        target: string;
        finish: { longitude: number; latitude: number } | null;
        finishSource: string;
        finishConfirmed: boolean;
    } | null;
    walkPresent: boolean;
    walkConfirmed: boolean;
    startWalkDisabled: boolean;
    confirmFinishVisible: boolean;
    confirmFinishDisabled: boolean;
    adjustFinishVisible: boolean;
    cancelWalkVisible: boolean;
    targetReached: boolean;
    progressText: string | null;
    progressMiles: number | null;
    pendingCount: number;
    directions: string | null;
    kinds: string[];
    answers: string[];
    labels: string[];
    remainingText: string | null;
    startPinned: boolean;
    finishPinned: boolean;
    startStatus: string | null;
    finishStatus: string | null;
    divider: boolean;
    crosshair: boolean;
    confirmCrosshair: boolean;
    error: string | null;
    targetError: string | null;
    answerDisabled: boolean;
    preview: { keep: number | null; exclude: number | null; selected: string | null } | null;
    summary: {
        answer: string | null;
        impactPercent: number | null;
        remainingPercent: number | null;
    } | null;
    /** Deployed URL, handoff/clipboard captures and controlled geolocation state. */
    exchange: ExchangeSnapshot;
};

const PANEL = '[data-testid="clue-panel-body"]';
const RADAR_FORM = '[data-testid="radar-form"]';
const THERMOMETER_PANEL = '[data-testid="thermometer-panel"]';
const FINISH_STEPS = ["actions", "share", "manual", "confirm"];
const BASE_STEPS = ["distance", "start", "finish", "preview"] as const;
const STEP_LABELS: Record<(typeof BASE_STEPS)[number], string> = {
    distance: "Distance",
    start: "Start",
    finish: "Finish",
    preview: "Preview",
};
const START_POINT = { x: 520, y: 180 };
const FINISH_POINT = { x: 620, y: 420 };
const GPS_POINT = { latitude: 37.7749, longitude: -122.4194 };

async function guidedStep(
    page: Page,
    rootSelector = THERMOMETER_PANEL
): Promise<string | null> {
    if (!(await page.locator(rootSelector).count())) return null;
    return page.locator(rootSelector).getAttribute("data-guided-step");
}

async function waitGuidedStep(
    page: Page,
    step: string,
    rootSelector = THERMOMETER_PANEL
) {
    await page.locator(`${rootSelector}[data-guided-step="${step}"]`).waitFor();
}

async function waitGuidedStepChange(
    page: Page,
    previous: string | null,
    rootSelector = THERMOMETER_PANEL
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

async function backToPreview(page: Page) {
    for (let attempt = 0; attempt < 8; attempt++) {
        const step = await guidedStep(page);
        if (step === "preview") return;
        if (!step || !FINISH_STEPS.includes(step)) return;
        const back = page.locator(`${THERMOMETER_PANEL} button[aria-label^="Back to "]`);
        if (!(await back.count())) break;
        await back.first().click();
        await waitGuidedStepChange(page, step);
    }
    throw new Error("Could not return the Thermometer panel to preview.");
}

async function goToBaseStep(page: Page, target: (typeof BASE_STEPS)[number]) {
    let step = await guidedStep(page);
    if (!step) throw new Error("The Thermometer panel is not open.");
    if (FINISH_STEPS.includes(step)) {
        await backToPreview(page);
        step = await guidedStep(page);
    }
    if (step === target) return;
    if (!step || !BASE_STEPS.includes(step as (typeof BASE_STEPS)[number])) {
        throw new Error(`Unknown Thermometer guided step ${step}.`);
    }
    const currentIndex = BASE_STEPS.indexOf(step as (typeof BASE_STEPS)[number]);
    const targetIndex = BASE_STEPS.indexOf(target);
    if (targetIndex < currentIndex) {
        await page
            .locator(`${THERMOMETER_PANEL} button[aria-label="Edit ${STEP_LABELS[target]}"]`)
            .click();
        await waitGuidedStep(page, target);
        return;
    }
    for (let attempt = 0; attempt < 10; attempt++) {
        const current = await guidedStep(page);
        if (current === target) return;
        if (current === "distance") {
            await clickWhenEnabled(page, "thermometer-distance-continue");
            await waitGuidedStepChange(page, "distance");
        } else if (current === "start") {
            await clickWhenEnabled(page, "thermometer-confirm-start");
            await waitGuidedStepChange(page, "start");
        } else if (current === "finish") {
            await clickWhenEnabled(page, "thermometer-confirm-finish-location");
            await waitGuidedStepChange(page, "finish");
        } else if (current && FINISH_STEPS.includes(current)) {
            await backToPreview(page);
        } else {
            throw new Error(`Cannot advance the Thermometer panel from ${current}.`);
        }
    }
    throw new Error(`Could not reach the Thermometer ${target} step.`);
}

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

async function mockLocation(
    page: Page,
    action: Extract<ManualThermometerAction, { op: "mockLocation" }>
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
    action: Extract<ManualThermometerAction, { op: "resolveLocation" }>
) {
    await resolveGeolocation(page, action.at);
}

async function openThermometer(page: Page) {
    if ((await panelView(page)) !== "ask") {
        await page.getByTestId("nav-ask").click();
    }
    await page.locator(`${PANEL}[data-panel-view="ask"]`).waitFor();
    await page.getByTestId("ask-thermometer").click();
    await page
        .locator(
            `${PANEL}[data-panel-view="thermometer"], [data-testid="draft-replace"], [data-testid="draft-banner"]`
        )
        .first()
        .waitFor();
}

async function openRadar(page: Page) {
    if ((await panelView(page)) !== "ask") {
        await page.getByTestId("nav-ask").click();
    }
    await page.locator(`${PANEL}[data-panel-view="ask"]`).waitFor();
    await page.getByTestId("ask-radar").click();
    await page
        .locator(`${PANEL}[data-panel-view="radar"], [data-testid="draft-replace"]`)
        .first()
        .waitFor();
}

async function createRadarDraft(page: Page) {
    await openRadar(page);
    await waitGuidedStep(page, "radius", RADAR_FORM);
    await clickWhenEnabled(page, "radar-radius-continue");
    await waitGuidedStep(page, "origin", RADAR_FORM);
    await page.getByTestId("radar-pick-map").click();
    await page.getByTestId("radar-directions").filter({ hasText: "Click the map" }).waitFor();
    await page.mouse.click(650, 140);
    await page.getByTestId("radar-directions").filter({ hasText: "Center pinned" }).waitFor();
    await page.getByTestId("clue-panel-close").click();
    await page.locator(PANEL).waitFor({ state: "detached" });
}

async function startWalk(page: Page) {
    await goToBaseStep(page, "start");
    const button = page.getByTestId("thermometer-start-walk");
    await button.waitFor();
    await page.waitForFunction((selector) => {
        return document.querySelector<HTMLButtonElement>(selector)?.disabled === false;
    }, '[data-testid="thermometer-start-walk"]');
    await button.click();
    await page.getByTestId("thermometer-progress").waitFor();
    await waitGuidedStep(page, "finish");
}

async function confirmFinish(page: Page) {
    if ((await guidedStep(page)) !== "finish") {
        await goToBaseStep(page, "finish");
    }
    await page.waitForFunction(() => {
        const button = document.querySelector<HTMLButtonElement>(
            '[data-testid="thermometer-confirm-finish"]'
        );
        return Boolean(button && !button.disabled);
    });
    await page.getByTestId("thermometer-confirm-finish").click();
    await page.getByTestId("thermometer-adjust-finish").waitFor();
    await waitGuidedStep(page, "preview");
}

async function adjustFinish(page: Page) {
    await page.getByTestId("thermometer-adjust-finish").click();
    await page.getByTestId("thermometer-confirm-finish").waitFor();
    await waitGuidedStep(page, "finish");
}

async function cancelWalk(page: Page) {
    await page.getByTestId("thermometer-cancel-walk").click();
    await waitGuidedStep(page, "distance");
}

async function setAside(page: Page) {
    if ((await guidedStep(page)) !== "preview") {
        await goToBaseStep(page, "preview");
    }
    await clickWhenEnabled(page, "guided-preview-continue");
    await waitGuidedStep(page, "actions");
    await clickWhenEnabled(page, "thermometer-set-aside");
    await page.locator(PANEL).waitFor({ state: "detached" });
    await page.getByTestId("pending-indicator").waitFor();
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
    // A live, unconfirmed walk must show the fix; manual and confirmed
    // finishes deliberately keep their old point.
    await page.waitForFunction(({ key, latitude, longitude }) => {
        const raw = localStorage.getItem(key);
        if (!raw) return true;
        const walk = JSON.parse(raw) as {
            finish: { latitude: number; longitude: number } | null;
            finishSource: string;
            finishConfirmed: boolean;
        };
        if (walk.finishSource !== "live" || walk.finishConfirmed) return true;
        return Boolean(
            walk.finish &&
                Math.abs(walk.finish.latitude - latitude) < 1e-9 &&
                Math.abs(walk.finish.longitude - longitude) < 1e-9
        );
    }, { key: ACTIVE_WALK_STORAGE_KEY, ...at });
}

async function placeEndpoint(
    page: Page,
    endpoint: "start" | "finish",
    at: { x: number; y: number }
) {
    await goToBaseStep(page, endpoint);
    const liveWalk = (await page.getByTestId("thermometer-progress").count()) > 0;
    const button = page.getByTestId(`thermometer-place-${endpoint}`);
    // A rejected coincident click leaves the endpoint in placement mode, so
    // clicking the button again would cancel it. Only start a new pick when
    // the endpoint is not already being placed.
    if ((await button.getAttribute("aria-pressed")) !== "true") {
        await button.click();
    }
    await page
        .getByTestId("thermometer-directions")
        .filter({ hasText: `Click the map to place the ${endpoint}` })
        .waitFor();
    await page.mouse.click(at.x, at.y);
    if (endpoint === "start") {
        await page.getByTestId("thermometer-confirm-start").waitFor();
        return;
    }
    if (liveWalk) {
        await page.getByTestId("thermometer-finish-pin").waitFor();
        return;
    }
    await page.waitForFunction(() => {
        const confirm = document.querySelector<HTMLButtonElement>(
            '[data-testid="thermometer-confirm-finish-location"]'
        );
        return Boolean(confirm && !confirm.disabled);
    });
    await clickWhenEnabled(page, "thermometer-confirm-finish-location");
    await waitGuidedStepChange(page, "finish");
}

async function placeFinishAtStart(page: Page) {
    await goToBaseStep(page, "finish");
    await page.getByTestId("thermometer-place-finish").click();
    await page
        .getByTestId("thermometer-directions")
        .filter({ hasText: "Click the map to place the finish" })
        .waitFor();
    await page.mouse.click(START_POINT.x, START_POINT.y);
    await page.getByTestId("thermometer-error").waitFor();
}

async function answer(page: Page, direction: "keep" | "exclude") {
    if ((await guidedStep(page)) !== "preview") {
        await goToBaseStep(page, "preview");
    }
    await clickWhenEnabled(page, "guided-preview-continue");
    await waitGuidedStep(page, "actions");
    await page.getByTestId("record-manually").click();
    await waitGuidedStep(page, "manual");
    await page.getByTestId(`guided-manual-${direction}`).click();
    await waitGuidedStep(page, "confirm");
    await clickWhenEnabled(
        page,
        direction === "keep" ? "thermometer-save-hotter" : "thermometer-save-colder"
    );
    await page.getByTestId("answer-summary").waitFor();
    await page.locator(PANEL).waitFor({ state: "detached" });
}

async function setTargetPreset(page: Page, miles: number) {
    await goToBaseStep(page, "distance");
    await page
        .locator(`[data-testid="thermometer-target"][data-target-miles="${miles}"]`)
        .click();
    await waitGuidedStepChange(page, "distance");
    if ((await guidedStep(page)) !== "start") return;
    const startPinned = (await page.getByTestId("thermometer-start-pin").count()) > 0;
    const finishPinned = (await page.getByTestId("thermometer-finish-pin").count()) > 0;
    if (!startPinned || !finishPinned) return;
    await clickWhenEnabled(page, "thermometer-confirm-start");
    await waitGuidedStepChange(page, "start");
    if ((await guidedStep(page)) === "finish") {
        await clickWhenEnabled(page, "thermometer-confirm-finish-location");
        await waitGuidedStepChange(page, "finish");
    }
}

async function setTargetCustom(page: Page, miles: string) {
    await goToBaseStep(page, "distance");
    await page.getByTestId("thermometer-target-input").fill(miles);
    await page.waitForFunction((value) => {
        const input = document.querySelector<HTMLInputElement>(
            '[data-testid="thermometer-target-input"]'
        );
        return input?.value === value;
    }, miles);
}

async function selectPreview(page: Page, direction: "keep" | "exclude") {
    if ((await guidedStep(page)) !== "preview") {
        await goToBaseStep(page, "preview");
    }
    await page.getByTestId(`thermometer-preview-${direction}`).click();
    await page.waitForFunction((wanted) => {
        const button = document.querySelector(
            `[data-testid="thermometer-preview-${wanted}"]`
        );
        return button?.getAttribute("aria-pressed") === "true";
    }, direction);
}

async function undo(page: Page) {
    await page.getByTestId("answer-summary-undo").click();
    await page.getByTestId("answer-summary").waitFor({ state: "detached" });
}

async function collapse(page: Page) {
    await page.getByTestId("seeker-panel-collapse").click();
    await page.locator(`${PANEL}[data-collapsed="true"]`).waitFor();
}

async function reopen(page: Page) {
    await page.getByTestId("seeker-panel-reopen").click();
    await page.locator(`${PANEL}[data-collapsed="false"]`).waitFor();
}

async function closePanel(page: Page) {
    await page.getByTestId("clue-panel-close").click();
    await page.locator(PANEL).waitFor({ state: "detached" });
}

async function reload(page: Page) {
    await page.reload();
    await page.locator(".mapboxgl-canvas").waitFor();
    await page.locator('[data-testid="remaining-percent"]').waitFor();
}

async function discard(page: Page) {
    await page.getByTestId("thermometer-discard-draft").click();
    await page.locator(PANEL).waitFor({ state: "detached" });
}

async function phoneBeginPlace(page: Page, endpoint: "start" | "finish") {
    if (endpoint === "start") {
        if ((await guidedStep(page)) !== "start") {
            await goToBaseStep(page, "start");
        }
    } else if ((await guidedStep(page)) === "start") {
        // The crosshair confirmation normally advances to finish; if the
        // start step is still mounted, confirm it before picking the finish.
        await clickWhenEnabled(page, "thermometer-confirm-start");
        await waitGuidedStep(page, "finish");
    } else if ((await guidedStep(page)) !== "finish") {
        await goToBaseStep(page, "finish");
    }
    await page.getByTestId(`thermometer-place-${endpoint}`).click();
    await page.getByTestId("thermometer-crosshair").waitFor();
    await page.getByTestId("thermometer-confirm-crosshair").waitFor();
}

async function phoneConfirm(
    page: Page,
    endpoint: "start" | "finish",
    drag?: { dx: number; dy: number }
) {
    if (drag) {
        const start = { x: 200, y: 150 };
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(start.x + drag.dx, start.y + drag.dy, { steps: 8 });
        await page.mouse.up();
        await page.clock.fastForward(1_000);
    }
    await page.getByTestId("thermometer-confirm-crosshair").click();
    await page.getByTestId(`thermometer-${endpoint}-pin`).waitFor();
    if (endpoint === "start") {
        await waitGuidedStep(page, "finish");
    } else {
        const liveWalk = (await page.getByTestId("thermometer-progress").count()) > 0;
        await waitGuidedStep(page, liveWalk ? "finish" : "preview");
    }
}

export const manualThermometer = host<
    { browser: Browser; page: Page },
    ManualThermometerAction,
    null,
    ManualThermometerSnapshot
>({
    open: () => launchPage(),
    async act({ page }, action) {
        switch (action.op) {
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
            case "openThermometer":
                await openThermometer(page);
                break;
            case "openRadar":
                await openRadar(page);
                break;
            case "createRadarDraft":
                await createRadarDraft(page);
                break;
            case "resume":
                await page.getByTestId("draft-resume").click();
                await page.locator(`${PANEL}[data-panel-view="thermometer"]`).waitFor();
                break;
            case "discardAndStart":
                await page.getByTestId("draft-discard-and-start").click();
                await page.locator(`${PANEL}[data-panel-view="thermometer"]`).waitFor();
                break;
            case "startWalk":
                await startWalk(page);
                break;
            case "confirmFinish":
                await confirmFinish(page);
                break;
            case "adjustFinish":
                await adjustFinish(page);
                break;
            case "cancelWalk":
                await cancelWalk(page);
                break;
            case "setAside":
                await setAside(page);
                break;
            case "setTargetPreset":
                await setTargetPreset(page, action.miles);
                break;
            case "setTargetCustom":
                await setTargetCustom(page, action.miles);
                break;
            case "placeStart":
                await placeEndpoint(page, "start", action.at ?? START_POINT);
                break;
            case "placeFinish":
                await placeEndpoint(page, "finish", action.at ?? FINISH_POINT);
                break;
            case "placeFinishAtStart":
                await placeFinishAtStart(page);
                break;
            case "selectPreview":
                await selectPreview(page, action.answer);
                break;
            case "answer":
                await answer(page, action.answer);
                break;
            case "undo":
                await undo(page);
                break;
            case "collapse":
                await collapse(page);
                break;
            case "reopen":
                await reopen(page);
                break;
            case "close":
                await closePanel(page);
                break;
            case "reload":
                await reload(page);
                break;
            case "discard":
                await discard(page);
                break;
            case "phone":
                await page.setViewportSize({ width: 390, height: 844 });
                await page.getByTestId("nav-ask").waitFor();
                break;
            case "phoneBeginPlace":
                await phoneBeginPlace(page, action.endpoint);
                break;
            case "phoneConfirm":
                await phoneConfirm(page, action.endpoint, action.drag);
                break;
        }
        await page.clock.fastForward(SAVE_DELAY_MS);
    },
    async observe({ page }) {
        await page.locator(".mapboxgl-canvas").waitFor();
        const exchange = await readExchange(page);
        const data = await page.evaluate(({ draftKey, walkKey }) => {
            const savedRaw = localStorage.getItem("jetlag-helper-state");
            const saved = savedRaw ? (JSON.parse(savedRaw) as SavedState) : null;
            const draftRaw = localStorage.getItem(draftKey);
            const walkRaw = localStorage.getItem(walkKey);
            const walk = walkRaw ? JSON.parse(walkRaw) : null;
            const clues = saved?.clues ?? [];
            const panel = document.querySelector('[data-testid="clue-panel-body"]');
            const previewRoot = document.querySelector('[data-testid="thermometer-outcomes"]');
            const share = (answer: string) =>
                previewRoot
                    ?.querySelector(`[data-testid="thermometer-preview-${answer}"] strong`)
                    ?.textContent ?? null;
            const selected = previewRoot
                ?.querySelector('[data-testid^="thermometer-preview-"][aria-pressed="true"]')
                ?.getAttribute("data-testid")
                ?.replace("thermometer-preview-", "") ?? null;
            const summaryEl = document.querySelector('[data-testid="answer-summary"]');
            const text = (selector: string) =>
                document.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim() ?? null;
            const startPinned = Boolean(
                document.querySelector('[data-testid="thermometer-start-pin"]')
            );
            const finishPinned = Boolean(
                document.querySelector('[data-testid="thermometer-finish-pin"]')
            );
            const startStatusText = text('[data-testid="thermometer-start-status"]');
            const finishStatusText = text('[data-testid="thermometer-finish-status"]');
            const guidedRoot = document.querySelector('[data-testid="thermometer-panel"]');
            const guidedStep = guidedRoot?.getAttribute("data-guided-step") ?? null;
            let answerDisabled: boolean;
            if (guidedStep === "preview") {
                const continueButton = document.querySelector<HTMLButtonElement>(
                    '[data-testid="guided-preview-continue"]'
                );
                answerDisabled = !continueButton || continueButton.disabled;
            } else if (
                guidedStep !== null &&
                ["actions", "share", "manual", "confirm"].includes(guidedStep)
            ) {
                const answerControls = Array.from(
                    document.querySelectorAll<HTMLButtonElement>(
                        '[data-testid="record-manually"], ' +
                            '[data-testid="guided-manual-keep"], ' +
                            '[data-testid="guided-manual-exclude"], ' +
                            '[data-testid="thermometer-save-hotter"], ' +
                            '[data-testid="thermometer-save-colder"]'
                    )
                );
                answerDisabled =
                    answerControls.length === 0 ||
                    !answerControls.some((button) => !button.disabled);
            } else {
                answerDisabled = true;
            }
            const progressText = text('[data-testid="thermometer-progress"]');
            const progressMatch = /([\d.]+) mi/.exec(progressText ?? "");
            return {
                panel: panel?.getAttribute("data-panel-view") ?? null,
                collapsed: panel?.getAttribute("data-collapsed") === "true",
                panelRect: panel
                    ? (() => {
                          const rect = panel.getBoundingClientRect();
                          return {
                              left: rect.left,
                              top: rect.top,
                              right: rect.right,
                              bottom: rect.bottom,
                          };
                      })()
                    : null,
                viewport: { width: innerWidth, height: innerHeight },
                draft: draftRaw ? JSON.parse(draftRaw) : null,
                walk,
                walkPresent: Boolean(walk),
                walkConfirmed: walk?.finishConfirmed === true,
                startWalkDisabled:
                    document.querySelector<HTMLButtonElement>(
                        '[data-testid="thermometer-start-walk"]'
                    )?.disabled ?? false,
                confirmFinishVisible: Boolean(
                    document.querySelector('[data-testid="thermometer-confirm-finish"]')
                ),
                confirmFinishDisabled:
                    document.querySelector<HTMLButtonElement>(
                        '[data-testid="thermometer-confirm-finish"]'
                    )?.disabled ?? false,
                adjustFinishVisible: Boolean(
                    document.querySelector('[data-testid="thermometer-adjust-finish"]')
                ),
                cancelWalkVisible: Boolean(
                    document.querySelector('[data-testid="thermometer-cancel-walk"]')
                ),
                targetReached: Boolean(
                    document.querySelector('[data-testid="thermometer-target-reached"]')
                ),
                progressText,
                progressMiles: progressMatch ? Number(progressMatch[1]) : null,
                pendingCount: Array.isArray(saved?.pendingQuestions)
                    ? saved.pendingQuestions.length
                    : 0,
                directions: text('[data-testid="thermometer-directions"]'),
                kinds: clues.map((clue) => clue.kind),
                answers: clues.map((clue) => clue.answer),
                labels: clues.map((clue) => clue.label),
                remainingText: text('[data-testid="remaining-percent"]'),
                startPinned,
                finishPinned,
                startStatus: startStatusText ?? (startPinned ? "Start pinned" : "Start not pinned"),
                finishStatus: finishStatusText ?? (finishPinned ? "Finish pinned" : "Finish not pinned"),
                divider:
                    document
                        .querySelector("[data-thermometer-divider]")
                        ?.getAttribute("data-thermometer-divider") === "on",
                crosshair: Boolean(document.querySelector('[data-testid="thermometer-crosshair"]')),
                confirmCrosshair: Boolean(
                    document.querySelector('[data-testid="thermometer-confirm-crosshair"]')
                ),
                error: text('[data-testid="thermometer-error"]'),
                targetError: text('[data-testid="thermometer-target-error"]'),
                answerDisabled,
                preview: previewRoot
                    ? { keep: share("keep"), exclude: share("exclude"), selected }
                    : null,
                summary: summaryEl
                    ? {
                          answer: summaryEl.getAttribute("data-answer"),
                          impactPercent: (() => {
                              const match = /([<>]?[\d.]+)%/.exec(
                                  summaryEl.querySelector('[data-testid="answer-summary-impact"]')
                                      ?.textContent ?? ""
                              );
                              return match ? Number(match[1].replace(/[<>]/g, "")) : null;
                          })(),
                          remainingPercent: (() => {
                              const match = /([<>]?[\d.]+)%/.exec(
                                  summaryEl.querySelector('[data-testid="answer-summary-remaining"]')
                                      ?.textContent ?? ""
                              );
                              return match ? Number(match[1].replace(/[<>]/g, "")) : null;
                          })(),
                      }
                    : null,
            };
        }, { draftKey: DRAFT_STORAGE_KEY, walkKey: ACTIVE_WALK_STORAGE_KEY });

        return {
            ...data,
            exchange,
            draft: data.draft as QuestionDraft | null,
            preview: data.preview
                ? {
                      keep: percentValue(data.preview.keep),
                      exclude: percentValue(data.preview.exclude),
                      selected: data.preview.selected,
                  }
                : null,
        };
    },
    close: ({ browser }) => browser.close(),
});
