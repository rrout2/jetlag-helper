import { host } from "@anomaly/tear/mbt";
import type { Browser, Page } from "playwright-core";

import type { SavedState } from "../src/utils/saveState";
import { DRAFT_STORAGE_KEY, type QuestionDraft } from "../src/utils/questionDraft";
import { SAVE_DELAY_MS, launchPage } from "./thermometerHost";

export type ManualThermometerAction =
    | { op: "mockLocation"; mode: "fixed" | "denied" }
    | { op: "openThermometer" }
    | { op: "resume" }
    | { op: "discardAndStart" }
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
};

const PANEL = '[data-testid="clue-panel-body"]';
const START_POINT = { x: 520, y: 180 };
const FINISH_POINT = { x: 620, y: 420 };
const GPS_POINT = { latitude: 37.7749, longitude: -122.4194 };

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

async function mockLocation(page: Page, mode: "fixed" | "denied") {
    await page.evaluate(({ mode, point }) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const scope = window as any;
        scope.__thermometerGeoMode = mode;
        Object.defineProperty(navigator, "geolocation", {
            configurable: true,
            value: {
                getCurrentPosition(
                    success: (position: unknown) => void,
                    error?: (reason: { code: number; message: string }) => void
                ) {
                    if (mode === "denied") {
                        error?.({ code: 1, message: "denied" });
                        return;
                    }
                    success({
                        coords: { ...point, accuracy: 8 },
                        timestamp: Date.now(),
                    });
                },
                watchPosition() {
                    return 0;
                },
                clearWatch() {},
            },
        });
    }, { mode, point: GPS_POINT });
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

async function placeEndpoint(
    page: Page,
    endpoint: "start" | "finish",
    at: { x: number; y: number }
) {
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
    await page.getByTestId(`thermometer-${endpoint}-pin`).waitFor();
}

async function placeFinishAtStart(page: Page) {
    await page.getByTestId("thermometer-place-finish").click();
    await page
        .getByTestId("thermometer-directions")
        .filter({ hasText: "Click the map to place the finish" })
        .waitFor();
    await page.mouse.click(START_POINT.x, START_POINT.y);
    await page.getByTestId("thermometer-error").waitFor();
}

async function answer(page: Page, direction: "keep" | "exclude") {
    await page
        .getByTestId(direction === "keep" ? "thermometer-save-hotter" : "thermometer-save-colder")
        .click();
    await page.getByTestId("answer-summary").waitFor();
    await page.locator(PANEL).waitFor({ state: "detached" });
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
}

export const manualThermometer = host<
    { browser: Browser; page: Page },
    ManualThermometerAction,
    null,
    ManualThermometerSnapshot
>({
    open: launchPage,
    async act({ page }, action) {
        switch (action.op) {
            case "mockLocation":
                await mockLocation(page, action.mode);
                break;
            case "openThermometer":
                await openThermometer(page);
                break;
            case "resume":
                await page.getByTestId("draft-resume").click();
                await page.locator(`${PANEL}[data-panel-view="thermometer"]`).waitFor();
                break;
            case "discardAndStart":
                await page.getByTestId("draft-discard-and-start").click();
                await page.locator(`${PANEL}[data-panel-view="thermometer"]`).waitFor();
                break;
            case "setTargetPreset":
                await page
                    .locator(
                        `[data-testid="thermometer-target"][data-target-miles="${action.miles}"]`
                    )
                    .click();
                break;
            case "setTargetCustom":
                await page.getByTestId("thermometer-target-input").fill(action.miles);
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
                await page
                    .getByTestId(`thermometer-preview-${action.answer}`)
                    .click();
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
        await page.locator('[data-testid="remaining-percent"]').waitFor();
        const data = await page.evaluate((draftKey) => {
            const savedRaw = localStorage.getItem("jetlag-helper-state");
            const saved = savedRaw ? (JSON.parse(savedRaw) as SavedState) : null;
            const draftRaw = localStorage.getItem(draftKey);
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
            const hotter = document.querySelector<HTMLButtonElement>(
                '[data-testid="thermometer-save-hotter"]'
            );
            const colder = document.querySelector<HTMLButtonElement>(
                '[data-testid="thermometer-save-colder"]'
            );
            const text = (selector: string) =>
                document.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim() ?? null;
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
                kinds: clues.map((clue) => clue.kind),
                answers: clues.map((clue) => clue.answer),
                labels: clues.map((clue) => clue.label),
                remainingText: text('[data-testid="remaining-percent"]'),
                startPinned: Boolean(document.querySelector('[data-testid="thermometer-start-pin"]')),
                finishPinned: Boolean(document.querySelector('[data-testid="thermometer-finish-pin"]')),
                startStatus: text('[data-testid="thermometer-start-status"]'),
                finishStatus: text('[data-testid="thermometer-finish-status"]'),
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
                answerDisabled: Boolean(hotter?.disabled || colder?.disabled),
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
        }, DRAFT_STORAGE_KEY);

        return {
            ...data,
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
