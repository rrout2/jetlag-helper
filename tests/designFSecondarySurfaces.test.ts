import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Page } from "playwright-core";

import { buildAnswerLink } from "../src/utils/shareLinks.ts";
import { deployedUrl } from "./exchangeHarness.ts";
import { advance } from "./seekerRenderedHelpers.ts";
import { launchPage } from "./thermometerHost.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };
const STATE_KEY = "jetlag-helper-state";
const PENDING_REFERENCE = "55555555-5555-4555-8555-555555555555";
const SHEET = '[data-testid="clue-panel-body"]';

const PAPER = "rgb(247, 243, 232)";
const RAISED = "rgb(255, 252, 244)";
const INSET = "rgb(236, 228, 210)";
const RULE = "rgb(212, 204, 186)";
const STRONG = "rgb(110, 122, 122)";
const INK = "rgb(23, 36, 44)";
const ACTION = "rgb(14, 106, 95)";
const ACTION_WASH = "rgb(226, 238, 233)";
const WARNING = "rgb(138, 90, 5)";
const WARNING_BG = "rgb(255, 240, 204)";

function radarClue(
    id: string,
    answer: "keep" | "exclude",
    enabled: boolean,
    center: { longitude: number; latitude: number },
    radiusMiles: number,
    answeredAt: string
) {
    return {
        id,
        kind: "radar" as const,
        label: "Radar",
        answer,
        enabled,
        center,
        radiusMiles,
        answeredAt,
    };
}

function clueLogGame() {
    return {
        version: 2,
        clues: [
            radarClue(
                "clue-off",
                "exclude",
                false,
                { longitude: -122.43, latitude: 37.76 },
                0.5,
                "2026-01-01T00:00:00.000Z"
            ),
            radarClue(
                "clue-keep-a",
                "keep",
                true,
                { longitude: -122.45, latitude: 37.78 },
                0.25,
                "2026-01-01T00:01:00.000Z"
            ),
            radarClue(
                "clue-keep-b",
                "keep",
                true,
                { longitude: -122.4, latitude: 37.73 },
                0.25,
                "2026-01-01T00:02:00.000Z"
            ),
        ],
        pendingQuestions: [],
    };
}

function pendingGame() {
    const question = {
        kind: "radar" as const,
        center: CENTER,
        radiusMiles: 1,
    };
    return {
        version: 2,
        clues: [],
        pendingQuestions: [{
            id: PENDING_REFERENCE,
            askedAt: "2026-01-01T00:00:00.000Z",
            question,
            finalized: { reference: PENDING_REFERENCE, question },
        }],
    };
}

async function seedState(page: Page, state: unknown, flag: string) {
    await page.context().addInitScript(
        ({ gameState, stateKey, marker }) => {
            if (sessionStorage.getItem(marker)) return;
            localStorage.setItem(stateKey, JSON.stringify(gameState));
            sessionStorage.setItem(marker, "1");
        },
        { gameState: state, stateKey: STATE_KEY, marker: flag }
    );
    await page.reload();
    await page.locator(".mapboxgl-canvas").waitFor();
    await advance(page);
}

async function disableMotion(page: Page) {
    await page.addStyleTag({
        content: "*, *::before, *::after { transition: none !important; animation: none !important; }",
    });
}

async function closeWorkspace(page: Page) {
    const close = page
        .locator('[data-testid="clue-panel-close"], [data-control="close"]')
        .first();
    if ((await close.count()) > 0) await close.click();
    await page.locator(SHEET).waitFor({ state: "detached" });
}

async function styleOf(page: Page, selector: string) {
    return page.locator(selector).first().evaluate((element) => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return {
            background: style.backgroundColor,
            color: style.color,
            borderColor: style.borderTopColor,
            borderStyle: style.borderTopStyle,
            borderLeftColor: style.borderLeftColor,
            radius: style.borderRadius,
            shadow: style.boxShadow,
            fontFamily: style.fontFamily,
            fontSize: style.fontSize,
            display: style.display,
            justifyContent: style.justifyContent,
            width: rect.width,
            height: rect.height,
        };
    });
}

test("secondary surface modules consume F tokens and retire legacy charcoal declarations", () => {
    const modules = [
        "src/components/CluePanel/ClueLog.module.css",
        "src/components/SeekerPanel/Review.module.css",
        "src/components/AnswerSummary/AnswerSummary.module.css",
        "src/components/TextHandoff/TextHandoff.module.css",
        "src/components/SettingsPanel/SettingsPanel.module.css",
    ];
    for (const path of modules) {
        const css = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
        assert.ok(css.includes("--f-"), `${path} consumes F tokens`);
    }
    const settings = readFileSync(
        new URL("../src/components/SettingsPanel/SettingsPanel.module.css", import.meta.url),
        "utf8"
    );
    assert.equal(/color-scheme:\s*dark/i.test(settings), false, "settings no longer forces dark controls");
    assert.equal(settings.includes("%23bbb8a9"), false, "settings select arrow uses F ink");
    for (const forbidden of [
        "rgba(242, 239, 228",
        "rgb(242 239 228",
        "rgba(0, 0, 0, 0.24)",
        "rgba(0, 0, 0, 0.28)",
    ]) {
        assert.equal(settings.includes(forbidden), false, `settings removed ${forbidden}`);
    }
    const handoff = readFileSync(
        new URL("../src/components/TextHandoff/TextHandoff.module.css", import.meta.url),
        "utf8"
    );
    assert.match(
        handoff,
        /:global\(html\[data-surface="seeker"\]\)[\s\S]*--f-/,
        "shared handoff scopes F overrides to the Seeker"
    );
});

test("Clues, Layers and Settings render F paper cards, switches and controls", {
    timeout: 90_000,
}, async () => {
    const device = await launchPage({
        viewport: { width: 390, height: 844 },
        geolocation: { mode: "fixed", point: CENTER },
        reducedMotion: "reduce",
    });
    const page = device.page;
    try {
        await seedState(page, clueLogGame(), "__design-f-secondary-clues");
        await disableMotion(page);
        await page.getByTestId("nav-clues").click();
        await advance(page);
        await page.getByTestId("clue-row").first().waitFor();

        const row = await styleOf(page, '[data-testid="clue-row"]');
        assert.equal(row.background, RAISED);
        assert.equal(row.borderColor, RULE);
        assert.equal(row.radius, "6px");
        assert.equal(await page.locator('[data-testid="clue-row"]').first().getAttribute("data-conflicting"), "true");

        const kind = await styleOf(page, '[data-testid="clue-row"] > div > span:first-child');
        assert.match(kind.fontFamily, /ui-monospace|SFMono-Regular/);
        assert.equal(kind.color, "rgb(63, 78, 86)");

        const toggle = await styleOf(page, '[data-testid="clue-answer-toggle"]');
        assert.equal(toggle.background, RAISED);
        assert.equal(toggle.borderColor, STRONG);
        assert.equal(toggle.color, INK);
        assert.ok(toggle.height >= 44);

        const state = await page.locator('[data-testid="clue-state"]').first().evaluate((element) => {
            const style = getComputedStyle(element);
            const marker = getComputedStyle(element, "::before");
            return {
                color: style.color,
                markerBackground: marker.backgroundColor,
                markerWidth: marker.width,
                markerHeight: marker.height,
            };
        });
        assert.equal(state.color, "rgb(63, 78, 86)");
        assert.equal(state.markerBackground, ACTION);
        assert.ok(parseFloat(state.markerWidth) > 0 && parseFloat(state.markerHeight) > 0);

        const cause = await styleOf(page, '[data-testid="clue-conflict-cause"]');
        assert.equal(cause.color, WARNING);
        assert.equal(cause.background, WARNING_BG);
        assert.equal(cause.borderLeftColor, WARNING);

        const firstRow = page.getByTestId("clue-row").first();
        await firstRow.getByTestId("clue-expand").click();
        await page.getByTestId("clue-details").waitFor();
        const details = await styleOf(page, '[data-testid="clue-details"]');
        assert.equal(details.background, INSET);
        assert.equal(details.borderStyle, "dashed");
        assert.equal(details.color, "rgb(63, 78, 86)");
        await closeWorkspace(page);

        await page.getByTestId("nav-settings").click();
        await advance(page);
        await page.getByTestId("layers-panel").waitFor();
        const sheet = await styleOf(page, SHEET);
        const overlay = await styleOf(page, '[data-testid="layers-overlay"]');
        assert.equal(overlay.color, INK);
        assert.equal(overlay.justifyContent, "space-between");
        assert.ok(overlay.width > sheet.width * 0.7, "switch row fills the sheet");
        assert.ok(overlay.height >= 44);
        for (const [id, label, initiallyOn] of [
            ["layers-overlay", "Remaining area", true],
            ["layers-boundaries", "Clue boundaries", true],
            ["settings-dark-mode", "Dark Mode", false],
        ] as const) {
            const row = page.getByTestId(id);
            const toggle = row.getByRole("switch", { name: label, exact: true });
            for (const checked of [initiallyOn, !initiallyOn]) {
                assert.equal(await toggle.isChecked(), checked);
                const { offset, inset } = await row.evaluate((element, isChecked) => {
                    const track = element.querySelector(".MuiSwitch-track")!.getBoundingClientRect();
                    const thumb = element.querySelector(".MuiSwitch-thumb")!.getBoundingClientRect();
                    return {
                        offset: thumb.y + thumb.height / 2 - (track.y + track.height / 2),
                        inset: isChecked ? track.right - thumb.right : thumb.left - track.left,
                    };
                }, checked);
                assert.ok(Math.abs(offset) <= 0.5, `${label} thumb is ${offset}px off center`);
                assert.equal(inset, 6, `${label} thumb has the same inset on either side`);
                if (checked === initiallyOn) {
                    await toggle.press("Space");
                } else {
                    await row.getByText(label, { exact: true }).click();
                }
            }
            assert.equal(await toggle.isChecked(), initiallyOn);
        }
        const switchClearance = await page.getByTestId("settings-panel").evaluate((panel) => {
            const body = panel.parentElement!;
            const toggle = panel.querySelector('[data-testid="layers-overlay"] .MuiSwitch-root')!;
            return body.getBoundingClientRect().right - toggle.getBoundingClientRect().right;
        });
        assert.ok(switchClearance >= 16, `switch is only ${switchClearance}px clear of the overlay scrollbar`);
        const emptyClear = await styleOf(page, '[data-testid="layers-clear"]');
        assert.equal(emptyClear.background, INSET);
        assert.equal(emptyClear.color, "rgb(63, 78, 86)");
        assert.equal(await page.getByTestId("layers-clear").isDisabled(), true);
        await page.getByTestId("layers-category").first().click();
        await advance(page);
        const selectedCategory = await styleOf(page, '[data-testid="layers-category"][aria-pressed="true"]');
        assert.equal(selectedCategory.background, ACTION);
        assert.equal(selectedCategory.color, RAISED);
        const clear = await styleOf(page, '[data-testid="layers-clear"]');
        assert.equal(clear.background, RAISED);
        assert.equal(clear.color, INK);
        assert.equal(await page.getByTestId("layers-clear").isEnabled(), true);
        await closeWorkspace(page);

        await page.locator('button[aria-label="Map settings"]').click();
        await page.getByTestId("settings-panel").waitFor();
        assert.equal(await page.locator(SHEET).getAttribute("data-panel-view"), "settings");
        assert.deepEqual(
            await page.getByTestId("settings-panel").getByRole("heading").allTextContents(),
            ["Layers", "Appearance", "Game", "Data"]
        );

        const select = await styleOf(page, '[data-testid="settings-map-style"]');
        assert.equal(select.background, RAISED);
        assert.equal(select.borderColor, STRONG);
        assert.equal(select.color, INK);
        assert.match(
            await page.getByTestId("settings-map-style").evaluate((element) =>
                getComputedStyle(element).backgroundImage
            ),
            /%233F4E56|#3F4E56/i
        );
        const clearData = await styleOf(page, '[data-testid="settings-clear-data"]');
        assert.equal(clearData.background, RAISED);
        assert.equal(clearData.color, "rgb(161, 46, 34)");
        assert.equal(clearData.borderColor, "rgb(161, 46, 34)");

        const gear = page.getByRole("button", { name: "Map settings" });
        assert.equal(await gear.getAttribute("aria-expanded"), "true");
        assert.equal(await page.getByRole("button", { name: "Layers", exact: true }).count(), 0);
        await page.getByTestId("settings-map-style").press("Escape");
        await page.getByTestId("settings-panel").waitFor({ state: "detached" });
        await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Map settings");
        assert.equal(await gear.getAttribute("aria-expanded"), "false");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("pending, share fallback, answer review and answer summary use F paper proof surfaces", {
    timeout: 90_000,
}, async () => {
    const device = await launchPage({
        viewport: { width: 390, height: 844 },
        handoff: "unavailable",
        clipboard: "unavailable",
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await seedState(page, pendingGame(), "__design-f-secondary-pending");
        await disableMotion(page);
        await page.getByTestId("pending-indicator").click();
        await advance(page);
        await page.getByTestId("pending-row").first().waitFor();
        const pendingRow = await styleOf(page, '[data-testid="pending-row"]');
        assert.equal(pendingRow.background, ACTION_WASH);
        assert.equal(pendingRow.borderColor, ACTION);
        await page.getByTestId("pending-open").first().click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();

        const card = await styleOf(page, '[data-testid="pending-panel"] > div');
        assert.equal(card.background, RAISED);
        assert.equal(card.borderColor, STRONG);
        assert.equal(card.radius, "6px");

        await page.getByTestId("text-handoff-share").click();
        await advance(page);
        await page.getByTestId("text-handoff-fallback").waitFor();
        const fallback = await styleOf(page, '[data-testid="text-handoff-fallback"]');
        assert.equal(fallback.background, RAISED);
        assert.equal(fallback.borderColor, STRONG);
        assert.equal(fallback.radius, "6px");
        const message = await styleOf(page, '[data-testid="text-handoff-message"]');
        assert.equal(message.background, PAPER);
        assert.equal(message.borderColor, STRONG);
        assert.equal(message.radius, "4px");
        // Clicking leaves the pointer over Share; inspect its resting style.
        await page.mouse.move(0, 0);
        const share = await styleOf(page, '[data-testid="text-handoff-share"]');
        assert.equal(share.background, ACTION);
        assert.equal(share.color, RAISED);
        const copy = await styleOf(page, '[data-testid="text-handoff-copy"]');
        assert.equal(copy.background, RAISED);
        assert.equal(copy.borderColor, STRONG);
        assert.equal(copy.color, INK);

        await page.getByTestId("pending-enter-answer").click();
        await page.getByTestId("pending-answer-keep").click();
        await advance(page);
        const impact = await styleOf(page, '[data-testid="pending-panel-impact-summary"]');
        assert.equal(impact.background, RAISED);
        assert.equal(impact.borderColor, STRONG);
        assert.equal(impact.radius, "6px");

        // Reopen the pending question to observe the selected choice itself.
        await page.getByRole("button", { name: "Edit Answer", exact: true }).click();
        await advance(page);
        const answerChoice = await styleOf(page, '[data-testid="pending-answer-keep"]');
        assert.equal(answerChoice.background, ACTION_WASH);
        assert.equal(answerChoice.borderColor, ACTION);
        assert.match(answerChoice.shadow, /4px 0px 0px 0px/);

        await page.getByTestId("pending-answer-keep").click();
        await page.getByTestId("pending-record-answer").click();
        await advance(page);
        await page.getByTestId("answer-summary").waitFor();
        const summary = await styleOf(page, '[data-testid="answer-summary"]');
        assert.equal(summary.background, RAISED);
        assert.equal(summary.borderColor, INK);
        assert.equal(summary.radius, "6px");
        assert.match(summary.shadow, /3px 3px 0/);
        const undo = await styleOf(page, '[data-testid="answer-summary-undo"]');
        assert.equal(undo.background, ACTION);
        assert.equal(undo.color, RAISED);

        // Answer review repeats the same paper cards and actions.
        await page.getByTestId("answer-summary-undo").click();
        await advance(page);

        const answerLink = deployedUrl(
            buildAnswerLink({ reference: PENDING_REFERENCE, answer: "keep" })
        ).href;
        await page.goto(answerLink);
        await page.locator(".mapboxgl-canvas").waitFor();
        await advance(page);
        await disableMotion(page);
        await page.getByTestId("answer-review-panel").waitFor();
        const reviewCard = await styleOf(page, '[data-testid="answer-review-answer"]');
        assert.equal(reviewCard.background, RAISED);
        assert.equal(reviewCard.borderColor, STRONG);
        assert.equal(reviewCard.radius, "6px");
        const reviewImpact = await styleOf(page, '[data-testid="answer-review-impact-summary"]');
        assert.equal(reviewImpact.background, RAISED);
        assert.equal(reviewImpact.borderColor, STRONG);
        const record = await styleOf(page, '[data-testid="answer-review-record"]');
        assert.equal(record.background, ACTION);
        assert.equal(record.color, RAISED);
        assert.ok(record.height >= 44);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
