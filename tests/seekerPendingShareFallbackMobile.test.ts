import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";

import { MapStatus } from "../src/consts/mapLayers.ts";
import { buildQuestionMessage } from "../src/utils/shareMessages.ts";
import { DEPLOYED_BASE_PATH, MAP_URL, readExchange } from "./exchangeHarness.ts";
import { launchPage, SAVE_DELAY_MS } from "./thermometerHost.ts";

const PHONE_SIZES = [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
];
const PENDING_REFERENCE = "33333333-3333-4333-8333-333333333333";
const LONG_NAME =
    "Zuckerberg San Francisco General Hospital and Trauma Center — Main Campus";
const REVISION = "m1-4f2a9c1b8e7d6035";
const SOURCE_KEY = `landmark:${MapStatus.HOSPITALS}:-122.41940:37.77490`;
const SEARCH_POINT = { longitude: -122.4194, latitude: 37.7749 };
const AREA = {
    type: "Polygon" as const,
    coordinates: [[
        [-122.43, 37.77],
        [-122.41, 37.77],
        [-122.41, 37.79],
        [-122.43, 37.79],
        [-122.43, 37.77],
    ]],
};
const FINALIZED = {
    reference: PENDING_REFERENCE,
    question: {
        kind: "matching" as const,
        category: MapStatus.HOSPITALS,
        selection: {
            type: "landmark" as const,
            id: SOURCE_KEY,
            name: LONG_NAME,
        },
        revision: REVISION,
    },
};
const EXPECTED_MESSAGE = buildQuestionMessage(FINALIZED, { baseUrl: MAP_URL.href });

function pendingGame() {
    return {
        version: 2,
        clues: [],
        pendingQuestions: [{
            id: PENDING_REFERENCE,
            askedAt: "2026-01-01T00:00:00.000Z",
            question: {
                kind: "matching" as const,
                area: AREA,
                label: LONG_NAME,
                sourceKey: SOURCE_KEY,
                location: { point: SEARCH_POINT, label: "Search point" },
                matching: {
                    category: MapStatus.HOSPITALS,
                    sourceKey: SOURCE_KEY,
                    label: LONG_NAME,
                    anchor: SEARCH_POINT,
                    revision: REVISION,
                },
            },
            finalized: FINALIZED,
        }],
    };
}

async function advance(page: Page) {
    await page.clock.fastForward(SAVE_DELAY_MS);
}

async function seedPendingGame(page: Page) {
    await page.context().addInitScript((state) => {
        if (sessionStorage.getItem("__pending-fallback-seeded")) return;
        localStorage.setItem("jetlag-helper-state", JSON.stringify(state));
        sessionStorage.setItem("__pending-fallback-seeded", "1");
    }, pendingGame());
    await page.reload();
    await page.locator(".mapboxgl-canvas").waitFor();
    await advance(page);
}

type ActionBox = {
    top: number;
    bottom: number;
    left: number;
    right: number;
    width: number;
    height: number;
};

type FallbackLayout = {
    viewport: { width: number; height: number };
    documentWidth: number;
    sheet: { top: number; bottom: number; left: number; right: number; height: number };
    body: {
        clientHeight: number;
        scrollHeight: number;
        scrollTop: number;
        overflowY: string;
    };
    clipped: string[];
    message: {
        text: string;
        tabIndex: number;
        clientHeight: number;
        scrollHeight: number;
        clientWidth: number;
        scrollWidth: number;
        overflowY: string;
        userSelect: string;
    };
    actions: Record<string, ActionBox>;
    mapExitCount: number;
    shellExitCount: number;
    idleChromeVisible: boolean;
};

async function fallbackLayout(page: Page): Promise<FallbackLayout> {
    return page.evaluate(() => {
        const sheet = document.querySelector<HTMLElement>(
            '[data-testid="clue-panel-body"]'
        );
        const panel = document.querySelector<HTMLElement>(
            '[data-testid="pending-panel"]'
        );
        const body = panel?.parentElement;
        const message = document.querySelector<HTMLElement>(
            '[data-testid="text-handoff-message"]'
        );
        if (!sheet || !body || !message) {
            throw new Error("Missing pending sheet, body, or fallback message");
        }
        const sheetRect = sheet.getBoundingClientRect();
        const clipped: string[] = [];
        for (const element of sheet.querySelectorAll("*")) {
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
        const actionIds = [
            "text-handoff-share",
            "text-handoff-copy",
            "pending-enter-answer",
            "pending-correct",
            "pending-panel-discard",
            "clue-panel-close",
        ];
        const actions: Record<string, ActionBox> = {};
        for (const id of actionIds) {
            const element = document.querySelector<HTMLElement>(
                `[data-testid="${id}"]`
            );
            if (!element) throw new Error(`Missing action ${id}`);
            const rect = element.getBoundingClientRect();
            actions[id] = {
                top: rect.top,
                bottom: rect.bottom,
                left: rect.left,
                right: rect.right,
                width: rect.width,
                height: rect.height,
            };
        }
        const style = getComputedStyle(message);
        const visible = (testId: string) => {
            const element = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
            if (!element) return false;
            const rect = element.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
        };
        return {
            viewport: { width: innerWidth, height: innerHeight },
            documentWidth: document.documentElement.scrollWidth,
            sheet: {
                top: sheetRect.top,
                bottom: sheetRect.bottom,
                left: sheetRect.left,
                right: sheetRect.right,
                height: sheetRect.height,
            },
            body: {
                clientHeight: body.clientHeight,
                scrollHeight: body.scrollHeight,
                scrollTop: body.scrollTop,
                overflowY: getComputedStyle(body).overflowY,
            },
            clipped,
            message: {
                text: message.textContent ?? "",
                tabIndex: message.tabIndex,
                clientHeight: message.clientHeight,
                scrollHeight: message.scrollHeight,
                clientWidth: message.clientWidth,
                scrollWidth: message.scrollWidth,
                overflowY: style.overflowY,
                userSelect: style.userSelect,
            },
            actions,
            mapExitCount: document.querySelectorAll(
                '[data-testid="pending-panel-close"]'
            ).length,
            shellExitCount: ["clue-panel-close", "pending-panel-close"].filter(visible).length,
            idleChromeVisible: visible("nav-clues") ||
                visible("remaining-percent") ||
                visible("pending-indicator"),
        };
    });
}

async function assertFallbackFits(
    page: Page,
    label: string
) {
    const layout = await fallbackLayout(page);
    assert.ok(
        layout.sheet.top >= layout.viewport.height * 0.25 - 1,
        `${label}: map stays visible above the sheet`
    );
    assert.ok(layout.sheet.bottom <= layout.viewport.height + 1, `${label}: sheet stays on screen`);
    assert.equal(layout.documentWidth <= layout.viewport.width, true, `${label}: no horizontal page scroll`);
    assert.equal(
        layout.body.overflowY,
        "hidden",
        `${label}: the sheet body never scrolls`
    );
    assert.ok(
        layout.body.scrollHeight <= layout.body.clientHeight + 1,
        `${label}: sheet content does not overflow (${layout.body.scrollHeight} > ${layout.body.clientHeight})`
    );
    assert.equal(layout.body.scrollTop, 0, `${label}: sheet stays at the top`);
    assert.deepEqual(layout.clipped, [], `${label}: no sheet content is clipped`);
    assert.equal(layout.message.text, EXPECTED_MESSAGE, `${label}: full message text is preserved`);
    assert.equal(layout.message.tabIndex, 0, `${label}: fallback message is focusable`);
    assert.equal(layout.message.overflowY, "auto", `${label}: message field scrolls internally`);
    assert.equal(layout.message.userSelect, "text", `${label}: message text is manually selectable`);
    assert.ok(
        layout.message.scrollHeight > layout.message.clientHeight,
        `${label}: long link is reachable by scrolling inside the message field`
    );
    assert.ok(
        layout.message.scrollWidth <= layout.message.clientWidth + 1,
        `${label}: message wraps without horizontal scrolling`
    );
    assert.ok(
        layout.message.scrollHeight <= 700,
        `${label}: message scroll height reflects the full text (${layout.message.scrollHeight})`
    );
    assert.equal(layout.mapExitCount, 0, `${label}: duplicate footer Map exit is removed on phones`);
    assert.equal(layout.shellExitCount, 1, `${label}: exactly one shell exit control is visible`);
    assert.equal(layout.idleChromeVisible, false, `${label}: idle dock chrome is hidden under the fallback sheet`);
    for (const [id, rect] of Object.entries(layout.actions)) {
        assert.ok(rect.width >= 44 && rect.height >= 44, `${label}: ${id} meets the 44px touch target`);
        assert.ok(rect.left >= layout.sheet.left - 1, `${label}: ${id} stays inside the sheet`);
        assert.ok(rect.right <= layout.sheet.right + 1, `${label}: ${id} stays inside the sheet`);
        assert.ok(rect.top >= layout.sheet.top - 1, `${label}: ${id} stays inside the sheet`);
        assert.ok(rect.bottom <= layout.sheet.bottom + 1, `${label}: ${id} stays inside the sheet`);
    }
    assert.ok(
        Math.abs(layout.actions["text-handoff-share"].top - layout.actions["text-handoff-copy"].top) <= 1,
        `${label}: share and copy stay on one compact row`
    );
    return layout;
}

test("long share fallback text fits the mobile pending sheet without modal scrolling or clipping", {
    timeout: 90_000,
}, async () => {
    assert.ok(
        EXPECTED_MESSAGE.includes(`${MAP_URL.origin}${DEPLOYED_BASE_PATH}#question=`),
        "fixture builds a realistic absolute question link"
    );
    assert.ok(EXPECTED_MESSAGE.length > 500, "fixture message is long enough to overflow a plain field");

    for (const viewport of PHONE_SIZES) {
        const size = `${viewport.width}x${viewport.height}`;
        const device = await launchPage({
            viewport,
            handoff: "unavailable",
            clipboard: "unavailable",
            geolocation: { mode: "fixed", point: SEARCH_POINT },
        });
        const page = device.page;
        try {
            await seedPendingGame(page);
            await page.getByTestId("pending-indicator").click();
            await page.getByTestId("pending-open").first().click();
            await page.getByTestId("pending-panel").waitFor();

            await page.getByTestId("text-handoff-share").click();
            await page
                .locator('[data-testid="text-handoff-fallback"][data-reason="unavailable"]')
                .waitFor();
            await page.waitForFunction(() =>
                document.activeElement?.getAttribute("data-testid") === "text-handoff-message"
            );
            await assertFallbackFits(page, `${size} unavailable share`);

            // Manual selection still exposes the complete message and internal
            // scrolling reaches the wrapped long link.
            const selected = await page.evaluate(() => {
                const message = document.querySelector('[data-testid="text-handoff-message"]');
                if (!message) throw new Error("Missing fallback message");
                const range = document.createRange();
                range.selectNodeContents(message);
                const selection = window.getSelection();
                if (!selection) throw new Error("Missing selection");
                selection.removeAllRanges();
                selection.addRange(range);
                const text = selection.toString();
                selection.removeAllRanges();
                return text;
            });
            assert.equal(selected, EXPECTED_MESSAGE, `${size}: manual selection reaches the full message`);
            const scrolled = await page.getByTestId("text-handoff-message").evaluate((element) => {
                element.scrollTop = element.scrollHeight;
                return { scrollTop: element.scrollTop, max: element.scrollHeight - element.clientHeight };
            });
            assert.ok(scrolled.max > 0 && scrolled.scrollTop > 0, `${size}: internal scroll reaches the end`);

            // Clipboard unavailable keeps the full fallback and all pending actions.
            await page.getByTestId("text-handoff-copy").click();
            await page
                .locator('[data-testid="text-handoff-fallback"][data-reason="copy-failed"]')
                .waitFor();
            await page.waitForFunction(() =>
                document.activeElement?.getAttribute("data-testid") === "text-handoff-message"
            );
            await assertFallbackFits(page, `${size} unavailable clipboard`);
            assert.match(
                await page.getByTestId("text-handoff-fallback").innerText(),
                /Couldn’t copy automatically/
            );
            assert.equal(await page.getByTestId("text-handoff-status").innerText(), "");
            const exchange = await readExchange(page);
            assert.equal(exchange.handoff.calls.length, 0);
            assert.equal(exchange.clipboard.calls.length, 0);

            // The other actions remain reachable on the fallback step.
            await page.getByTestId("pending-enter-answer").click();
            assert.equal(await page.getByTestId("text-handoff-fallback").count(), 0);
            await page.getByTestId("pending-answer-keep").click();
            await page.getByTestId("pending-record-answer").waitFor();
            const impactLayout = await page.evaluate(() => {
                const panel = document.querySelector('[data-testid="pending-panel"]');
                const body = panel?.parentElement;
                const summary = document.querySelector(
                    '[data-testid="pending-panel-impact-summary"]'
                );
                if (!panel || !body || !summary) throw new Error("Missing impact step");
                const visibleSummaryLabels = Array.from(summary.querySelectorAll("span"))
                    .filter((element) => getComputedStyle(element).display !== "none")
                    .map((element) => element.textContent?.trim());
                return {
                    bodyClientHeight: body.clientHeight,
                    bodyScrollHeight: body.scrollHeight,
                    visibleSummaryLabels,
                    visibleText: panel.innerText,
                };
            });
            assert.ok(
                impactLayout.bodyScrollHeight <= impactLayout.bodyClientHeight + 1,
                `${size}: impact step fits without scrolling`
            );
            assert.equal(
                impactLayout.visibleSummaryLabels.includes("Map effect"),
                false,
                `${size}: impact label does not repeat the guided prompt`
            );
            assert.match(impactLayout.visibleText, /Check the map effect/);

            // The header close still exits to the map without discarding the queue.
            await page.getByTestId("clue-panel-close").click();
            await page.locator('[data-testid="clue-panel-body"]').waitFor({ state: "detached" });
            assert.equal(await page.getByTestId("pending-indicator").isVisible(), true);
        } finally {
            await device.context.close();
            await device.browser.close();
        }
    }
});
