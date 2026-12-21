import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";

import { DRAFT_STORAGE_KEY } from "../src/utils/questionDraft.ts";
import { ACTIVE_WALK_STORAGE_KEY } from "../src/utils/liveWalk.ts";
import { emitGeolocation } from "./exchangeHarness.ts";
import { SAVE_DELAY_MS, launchPage } from "./thermometerHost.ts";
import {
    advance,
    questionFromMessage,
    shareHandoff,
    waitEnabled,
} from "./seekerRenderedHelpers.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };
const NEAR = { latitude: 37.778, longitude: -122.416 };
const FAR = { latitude: 37.783, longitude: -122.4194 };
const STATE_KEY = "jetlag-helper-state";
const SHEET = '[data-testid="clue-panel-body"]';
const THERMO = '[data-testid="thermometer-panel"]';

type StoredGame = {
    clues: Array<{
        id: string;
        kind: string;
        label: string;
        answer: string;
        answeredAt?: string;
        thermometer?: {
            start: { longitude: number; latitude: number };
            finish: { longitude: number; latitude: number };
            target: number;
        };
    }>;
    pendingQuestions: Array<{
        id: string;
        question: {
            kind: string;
            label?: string;
            thermometer?: { target?: number };
        };
    }>;
};

type StoredDraft = {
    kind?: string;
    start?: { longitude: number; latitude: number } | null;
    finish?: { longitude: number; latitude: number } | null;
    target?: string;
} | null;

type StoredWalk = {
    start: { longitude: number; latitude: number };
    target: string;
    finish: { longitude: number; latitude: number } | null;
    finishSource: string;
    finishConfirmed: boolean;
} | null;

async function storedGame(page: Page): Promise<StoredGame> {
    return page.evaluate((key) => {
        const raw = localStorage.getItem(key);
        const parsed = raw
            ? (JSON.parse(raw) as {
                  clues?: StoredGame["clues"];
                  pendingQuestions?: StoredGame["pendingQuestions"];
              })
            : null;
        return {
            clues: parsed?.clues ?? [],
            pendingQuestions: parsed?.pendingQuestions ?? [],
        };
    }, STATE_KEY);
}

async function storedDraft(page: Page): Promise<StoredDraft> {
    return page.evaluate((key) => {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
    }, DRAFT_STORAGE_KEY);
}

async function storedWalk(page: Page): Promise<StoredWalk> {
    return page.evaluate((key) => {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
    }, ACTIVE_WALK_STORAGE_KEY);
}

async function openAsk(page: Page) {
    await page.getByTestId("nav-ask").click();
    await advance(page);
    await page.getByTestId("ask-panel").waitFor();
}

async function waitStep(page: Page, step: string) {
    await page.locator(`${THERMO}[data-guided-step="${step}"]`).waitFor();
}

async function waitForStartCaptured(page: Page) {
    await page.waitForFunction((key) => {
        const raw = localStorage.getItem(key);
        if (!raw) return false;
        const draft = JSON.parse(raw) as {
            kind?: string;
            start?: unknown;
        };
        return draft.kind === "thermometer" && Boolean(draft.start);
    }, DRAFT_STORAGE_KEY);
    await waitStep(page, "distance");
}

async function openThermometer(page: Page) {
    await openAsk(page);
    await page.getByTestId("ask-thermometer").click();
    await advance(page);
    await waitStep(page, "distance");
    await waitForStartCaptured(page);
}

async function waitStepDetached(page: Page) {
    await page.locator(SHEET).waitFor({ state: "detached" });
}

async function trailState(page: Page) {
    return page
        .locator(`${THERMO} ol[aria-label="Progress"] > li`)
        .evaluateAll((items) =>
            items.map((item) => {
                const button = item.querySelector("button");
                return {
                    label: button
                        ? button.getAttribute("aria-label")
                        : (item.textContent ?? "").replace("✓", "").trim(),
                    current: item.getAttribute("aria-current"),
                    edit: Boolean(button),
                };
            })
        );
}

async function visibleShellExitCount(page: Page) {
    return page.evaluate(() => {
        const visible = (selector: string) => {
            const element = document.querySelector(selector);
            if (!element) return false;
            const rect = element.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
        };
        return (
            ["clue-panel-close", "pending-panel-close"].filter((id) =>
                visible(`[data-testid="${id}"]`)
            ).length +
            Number(visible('[data-testid="nav-ask"][data-control="close"]'))
        );
    });
}

async function placeFinishOnDesktop(page: Page) {
    await page.getByTestId("thermometer-place-finish").click();
    await page
        .getByTestId("thermometer-directions")
        .filter({ hasText: "Click the map to place the finish" })
        .waitFor();
    await page.mouse.click(620, 420);
    await page.waitForFunction(() => {
        const status = document.querySelector(
            '[data-testid="thermometer-finish-status"]'
        )?.textContent;
        return Boolean(status && !status.includes("not pinned"));
    });
    await waitEnabled(page, "thermometer-confirm-finish-location");
    await page.getByTestId("thermometer-confirm-finish-location").click();
    await advance(page);
    await waitStep(page, "preview");
}

async function openThermometerManualPreview(
    page: Page,
    preset?: number
): Promise<void> {
    await openThermometer(page);
    if (preset === undefined) {
        await waitEnabled(page, "thermometer-distance-continue");
        await page.getByTestId("thermometer-distance-continue").click();
    } else {
        await page
            .locator(`[data-testid="thermometer-target"][data-target-miles="${preset}"]`)
            .click();
    }
    await advance(page);
    await waitStep(page, "start");
    await page.waitForFunction(() => {
        return document
            .querySelector('[data-testid="thermometer-start-status"]')
            ?.textContent?.includes("37.77490");
    });
    await waitEnabled(page, "thermometer-confirm-start");
    await page.getByTestId("thermometer-confirm-start").click();
    await advance(page);
    await waitStep(page, "finish");
    await placeFinishOnDesktop(page);
}

test("Thermometer manual journey pins progress, distance validation, endpoints, preview and back navigation", { timeout: 90_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 800, height: 600 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);
        await openThermometer(page);

        assert.equal(await page.getByTestId("thermometer-panel").getAttribute("data-guided-step"), "distance");
        assert.deepEqual(await trailState(page), [
            { label: "Distance", current: "step", edit: false },
            { label: "Start", current: null, edit: false },
            { label: "Finish", current: null, edit: false },
            { label: "Preview", current: null, edit: false },
        ]);
        assert.match(
            await page.locator(`${THERMO} h3`).innerText(),
            /1\/4[\s\S]*How far will you walk\?/
        );
        assert.equal(await page.getByTestId("thermometer-directions").count(), 0);
        assert.equal(await page.getByTestId("thermometer-endpoints").count(), 0);
        const presets = await page
            .locator('[data-testid="thermometer-target"]')
            .evaluateAll((buttons) =>
                buttons.map((button) => button.getAttribute("data-target-miles"))
            );
        assert.deepEqual(presets, ["0.5", "1", "2"]);
        assert.equal(
            await page
                .locator('[data-testid="thermometer-target"][data-target-miles="1"]')
                .getAttribute("aria-pressed"),
            "true"
        );
        assert.equal(await page.getByTestId("thermometer-target-input").inputValue(), "1");
        assert.equal(await page.getByTestId("thermometer-target-reset").count(), 0);
        assert.equal(
            await page.getByTestId("thermometer-target-hint").innerText(),
            "1 mi target · preview on the map."
        );
        assert.equal(await page.getByTestId("thermometer-distance-continue").isEnabled(), true);

        // A custom target must be positive; reset restores the default preset.
        await page.getByTestId("thermometer-target-input").fill("0");
        await advance(page);
        assert.equal(
            await page.getByTestId("thermometer-target-error").innerText(),
            "Enter a positive number of miles."
        );
        assert.equal(
            await page.getByTestId("thermometer-target-input").getAttribute("aria-invalid"),
            "true"
        );
        assert.equal(await page.getByTestId("thermometer-distance-continue").isEnabled(), false);
        await page.getByTestId("thermometer-target-reset").click();
        await advance(page);
        assert.equal(await page.getByTestId("thermometer-target-input").inputValue(), "1");
        assert.equal(await page.getByTestId("thermometer-target-error").count(), 0);
        assert.equal(
            await page.getByTestId("thermometer-target-hint").innerText(),
            "1 mi target · preview on the map."
        );
        assert.equal(await page.getByTestId("thermometer-distance-continue").isEnabled(), true);
        await page.getByTestId("thermometer-target-input").fill("1.5");
        await advance(page);
        assert.equal(
            await page.getByTestId("thermometer-target-hint").innerText(),
            "1.5 mi target · preview on the map."
        );
        await page
            .locator('[data-testid="thermometer-target"][data-target-miles="0.5"]')
            .click();
        await advance(page);
        await waitStep(page, "start");
        assert.equal((await storedDraft(page))?.target, "0.5");

        // Start step: GPS seeds the start, but confirmation is still explicit.
        assert.deepEqual(await trailState(page), [
            { label: "Edit Distance", current: null, edit: true },
            { label: "Start", current: "step", edit: false },
            { label: "Finish", current: null, edit: false },
            { label: "Preview", current: null, edit: false },
        ]);
        assert.match(
            await page.locator(`${THERMO} h3`).innerText(),
            /2\/4[\s\S]*Choose the start/
        );
        assert.equal(
            await page.getByTestId("thermometer-directions").innerText(),
            "Start pinned. Confirm to continue."
        );
        assert.match(
            await page.getByTestId("thermometer-start-status").innerText(),
            /Start[\s\S]*37\.77490, -122\.41940/i
        );
        assert.equal(await page.getByTestId("thermometer-finish-status").count(), 0);
        assert.equal(await page.getByTestId("thermometer-distance").count(), 0);
        assert.match(await page.getByTestId("thermometer-place-start").innerText(), /Re-pin start/);
        assert.equal(
            await page.getByTestId("thermometer-place-start").getAttribute("aria-pressed"),
            "false"
        );
        assert.match(
            await page.getByTestId("thermometer-confirm-start").innerText(),
            /Confirm location/
        );
        assert.equal(await page.getByTestId("thermometer-confirm-start").isEnabled(), true);
        assert.equal(await page.getByTestId("thermometer-start-walk").isEnabled(), true);
        assert.equal(await page.getByTestId("thermometer-discard-draft").innerText(), "Discard draft");

        // Back navigation to Distance preserves the pinned start and target.
        await page.getByRole("button", { name: "Edit Distance", exact: true }).click();
        await advance(page);
        await waitStep(page, "distance");
        assert.equal(
            await page
                .locator('[data-testid="thermometer-target"][data-target-miles="0.5"]')
                .getAttribute("aria-pressed"),
            "true"
        );
        assert.equal(await page.getByTestId("thermometer-target-input").inputValue(), "0.5");
        assert.equal(await page.getByTestId("thermometer-target-reset").count(), 1);
        assert.equal(
            await page.getByTestId("thermometer-target-hint").innerText(),
            "0.5 mi target · preview on the map."
        );
        await page.getByTestId("thermometer-distance-continue").click();
        await advance(page);
        await waitStep(page, "start");
        assert.match(
            await page.getByTestId("thermometer-start-status").innerText(),
            /37\.77490, -122\.41940/
        );

        await page.getByTestId("thermometer-confirm-start").click();
        await advance(page);
        await waitStep(page, "finish");
        assert.deepEqual(await trailState(page), [
            { label: "Edit Distance", current: null, edit: true },
            { label: "Edit Start", current: null, edit: true },
            { label: "Finish", current: "step", edit: false },
            { label: "Preview", current: null, edit: false },
        ]);
        assert.match(
            await page.locator(`${THERMO} h3`).innerText(),
            /3\/4[\s\S]*Place the finish/
        );
        assert.equal(
            await page.getByTestId("thermometer-directions").innerText(),
            "Start pinned. Place the finish on the map."
        );
        assert.match(
            await page.getByTestId("thermometer-start-status").innerText(),
            /37\.77490, -122\.41940/
        );
        assert.match(await page.getByTestId("thermometer-finish-status").innerText(), /not pinned/i);
        assert.equal(await page.getByTestId("thermometer-distance").count(), 0);
        assert.match(await page.getByTestId("thermometer-place-finish").innerText(), /Pick finish/);
        assert.equal(await page.getByTestId("thermometer-confirm-finish-location").count(), 0);

        // Edit Start keeps the start fixed while returning through Finish.
        await page.getByRole("button", { name: "Edit Start", exact: true }).click();
        await advance(page);
        await waitStep(page, "start");
        assert.equal(await page.getByTestId("thermometer-confirm-start").isVisible(), true);
        await page.getByTestId("thermometer-confirm-start").click();
        await advance(page);
        await waitStep(page, "finish");

        // Desktop placement requires an explicit map click and location confirmation.
        await page.getByTestId("thermometer-place-finish").click();
        await page
            .getByTestId("thermometer-directions")
            .filter({ hasText: "Click the map to place the finish" })
            .waitFor();
        assert.equal(
            await page.getByTestId("thermometer-place-finish").getAttribute("aria-pressed"),
            "true"
        );
        assert.match(await page.getByTestId("thermometer-place-finish").innerText(), /Picking/);
        await page.mouse.click(620, 420);
        await page.waitForFunction(() => {
            const status = document.querySelector(
                '[data-testid="thermometer-finish-status"]'
            )?.textContent;
            return Boolean(status && !status.includes("not pinned"));
        });
        await waitEnabled(page, "thermometer-confirm-finish-location");
        const finishStatus = await page.getByTestId("thermometer-finish-status").innerText();
        assert.match(finishStatus, /\d+\.\d{5}, -\d+\.\d{5}/);
        assert.match(
            await page.getByTestId("thermometer-distance").innerText(),
            /^\d+\.\d{2} mi between endpoints · 0\.5 mi target/
        );
        assert.match(
            await page.getByTestId("thermometer-confirm-finish-location").innerText(),
            /Confirm location/
        );

        // Returning through Edit Start keeps the placed finish.
        await page.getByRole("button", { name: "Edit Start", exact: true }).click();
        await advance(page);
        await waitStep(page, "start");
        await page.getByTestId("thermometer-confirm-start").click();
        await advance(page);
        await waitStep(page, "finish");
        assert.equal(await page.getByTestId("thermometer-finish-status").innerText(), finishStatus);

        await page.getByTestId("thermometer-confirm-finish-location").click();
        await advance(page);
        await waitStep(page, "preview");
        assert.deepEqual(await trailState(page), [
            { label: "Edit Distance", current: null, edit: true },
            { label: "Edit Start", current: null, edit: true },
            { label: "Edit Finish", current: null, edit: true },
            { label: "Preview", current: "step", edit: false },
        ]);
        assert.match(
            await page.locator(`${THERMO} h3`).innerText(),
            /4\/4[\s\S]*Preview question/
        );
        assert.match(
            await page.getByTestId("thermometer-panel").innerText(),
            /Is the Hider closer to the finish than the start\?/
        );
        const outcomes = page.getByTestId("thermometer-outcomes");
        await outcomes.waitFor();
        assert.equal(await outcomes.getAttribute("role"), "group");
        assert.equal(
            await outcomes.getAttribute("aria-label"),
            "Preview each answer without recording it"
        );
        assert.match(
            await page.getByTestId("thermometer-preview-keep").innerText(),
            /Hotter[\s\S]*remains/i
        );
        assert.match(
            await page.getByTestId("thermometer-preview-exclude").innerText(),
            /Colder[\s\S]*remains/i
        );
        assert.equal(
            await page.getByTestId("thermometer-preview-keep").getAttribute("aria-pressed"),
            "true"
        );
        assert.equal(
            await page.getByTestId("thermometer-preview-exclude").getAttribute("aria-pressed"),
            "false"
        );
        assert.equal(
            await page.getByTestId("thermometer-preview-note").innerText(),
            "Tap an outcome to preview it."
        );
        assert.equal(await page.getByTestId("guided-preview-continue").isEnabled(), true);
        assert.equal(await page.getByTestId("guided-actions").count(), 0);
        assert.equal(await page.getByTestId("record-manually").count(), 0);
        assert.equal(await page.getByTestId("text-handoff-share").count(), 0);
        assert.equal((await storedGame(page)).clues.length, 0);
        assert.match(await page.getByTestId("remaining-percent").innerText(), /^100%/);

        // Browsing outcomes is reversible and records nothing.
        await page.getByTestId("thermometer-preview-exclude").click();
        await advance(page);
        assert.equal(
            await page.getByTestId("thermometer-preview-exclude").getAttribute("aria-pressed"),
            "true"
        );
        assert.equal(
            await page.getByTestId("thermometer-preview-keep").getAttribute("aria-pressed"),
            "false"
        );
        assert.equal((await storedGame(page)).clues.length, 0);
        assert.match(await page.getByTestId("remaining-percent").innerText(), /^100%/);

        // Each earlier step is reachable from Preview without losing the endpoints.
        await page.getByRole("button", { name: "Edit Finish", exact: true }).click();
        await advance(page);
        await waitStep(page, "finish");
        assert.equal(await page.getByTestId("thermometer-finish-status").innerText(), finishStatus);
        await page.getByTestId("thermometer-confirm-finish-location").click();
        await advance(page);
        await waitStep(page, "preview");
        await page.getByRole("button", { name: "Edit Start", exact: true }).click();
        await advance(page);
        await waitStep(page, "start");
        await page.getByTestId("thermometer-confirm-start").click();
        await advance(page);
        await waitStep(page, "finish");
        await page.getByTestId("thermometer-confirm-finish-location").click();
        await advance(page);
        await waitStep(page, "preview");
        await page.getByRole("button", { name: "Edit Distance", exact: true }).click();
        await advance(page);
        await waitStep(page, "distance");
        assert.equal(await page.getByTestId("thermometer-target-input").inputValue(), "0.5");
        await page.getByTestId("thermometer-distance-continue").click();
        await advance(page);
        await waitStep(page, "start");
        await page.getByTestId("thermometer-confirm-start").click();
        await advance(page);
        await waitStep(page, "finish");
        await page.getByTestId("thermometer-confirm-finish-location").click();
        await advance(page);
        await waitStep(page, "preview");
        assert.equal(await page.getByTestId("thermometer-finish-status").count(), 0);
        assert.equal(await page.getByTestId("thermometer-outcomes").count(), 1);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("Thermometer finalization shares a question or records Colder with the previewed impact", { timeout: 75_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 800, height: 600 },
        handoff: "available",
        clipboard: "allow",
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);
        await openThermometerManualPreview(page, 1);
        const questionText = "Is the Hider closer to the finish than the start?";
        assert.match(await page.getByTestId("thermometer-panel").innerText(), new RegExp(questionText.replace("?", "\\?")));
        await page.getByTestId("guided-preview-continue").click();
        await advance(page);
        await waitStep(page, "actions");

        await page.getByTestId("guided-actions").waitFor();
        assert.equal(await page.getByTestId("thermometer-outcomes").count(), 0);
        assert.equal(await page.locator(`${THERMO} ol[aria-label="Progress"]`).count(), 0);
        assert.match(await page.locator(`${THERMO} h3`).innerText(), /Choose an action/);
        assert.equal(
            await page.getByRole("button", { name: "Back to Preview", exact: true }).count(),
            1
        );
        assert.match(await page.getByTestId("guided-open-share").innerText(), /Share question/);
        assert.match(await page.getByTestId("record-manually").innerText(), /Record answer myself/);
        assert.match(await page.getByTestId("thermometer-set-aside").innerText(), /Save for later/);
        assert.equal(await page.getByTestId("thermometer-set-aside").isEnabled(), true);
        assert.equal(await page.getByTestId("thermometer-discard-draft").innerText(), "Discard draft");
        assert.equal((await storedGame(page)).clues.length, 0);

        await page.getByTestId("guided-open-share").click();
        await advance(page);
        await waitStep(page, "share");
        await page.getByTestId("guided-share").waitFor();
        assert.match(
            await page.getByTestId("guided-share").innerText(),
            new RegExp(questionText.replace("?", "\\?"))
        );
        assert.match(await page.locator(`${THERMO} h3`).innerText(), /Share question/);
        assert.equal(
            await page.getByRole("button", { name: "Back to Action", exact: true }).count(),
            1
        );
        await waitEnabled(page, "text-handoff-share");
        await waitEnabled(page, "text-handoff-copy");
        assert.equal((await storedGame(page)).pendingQuestions.length, 0);
        const message = await shareHandoff(page, "text-handoff-share");
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        const { link, linkObj } = questionFromMessage(message);
        assert.match(link, /^http:\/\/jetlag\.localhost\/jetlag-helper\/#question=/);
        assert.equal(linkObj.question.kind, "thermometer");
        if (linkObj.question.kind !== "thermometer") return;
        assert.ok(Math.abs(linkObj.question.start.latitude - CENTER.latitude) < 1e-9);
        assert.ok(Math.abs(linkObj.question.start.longitude - CENTER.longitude) < 1e-9);
        const afterShare = await storedGame(page);
        assert.equal(afterShare.pendingQuestions.length, 1);
        assert.equal(afterShare.pendingQuestions[0].id, linkObj.reference);
        assert.equal(afterShare.clues.length, 0);
        assert.equal(await storedDraft(page), null);
        assert.equal(await storedWalk(page), null);
        await page.getByTestId("pending-panel-close").click();
        await page.getByTestId("pending-indicator").waitFor();
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "1"
        );

        // A second manual walk records Colder after confirming the previewed impact.
        await openThermometerManualPreview(page, 2);
        const excludeShare = (
            await page.getByTestId("thermometer-preview-exclude").locator("strong").innerText()
        ).trim();
        assert.match(excludeShare, /remains$/);
        await page.getByTestId("guided-preview-continue").click();
        await advance(page);
        await waitStep(page, "actions");
        await page.getByTestId("record-manually").click();
        await advance(page);
        await waitStep(page, "manual");

        await page.getByTestId("guided-manual").waitFor();
        assert.match(
            await page.getByTestId("guided-manual").innerText(),
            new RegExp(questionText.replace("?", "\\?"))
        );
        assert.equal(
            await page.getByRole("button", { name: "Back to Action", exact: true }).count(),
            1
        );
        assert.match(await page.getByTestId("guided-manual-keep").innerText(), /^Hotter$/i);
        assert.match(await page.getByTestId("guided-manual-exclude").innerText(), /^Colder$/i);
        assert.equal(await page.getByTestId("guided-confirm").count(), 0);
        assert.equal(await page.getByTestId("thermometer-save-colder").count(), 0);

        await page.getByTestId("guided-manual-exclude").click();
        await advance(page);
        await waitStep(page, "confirm");
        await page.getByTestId("guided-confirm").waitFor();
        assert.match(await page.locator(`${THERMO} h3`).innerText(), /Confirm the answer/);
        assert.equal(
            await page.getByRole("button", { name: "Back to Answer", exact: true }).count(),
            1
        );
        assert.equal(await page.getByTestId("guided-confirm-answer").innerText(), "Colder");
        assert.match(
            await page.getByTestId("guided-confirm-impact").innerText(),
            /Map effect[\s\S]*remains/i
        );
        assert.equal(
            (await page.getByTestId("guided-confirm-impact").innerText()).includes(excludeShare),
            true,
            "impact summary shows the previewed Colder share"
        );
        const record = page.getByTestId("thermometer-save-colder");
        assert.match(await record.innerText(), /Record answer · Colder/);
        assert.equal(await record.isEnabled(), true);
        assert.equal((await storedGame(page)).clues.length, 0);
        assert.notEqual(await storedDraft(page), null);

        await record.click();
        await advance(page);
        await page.getByTestId("answer-summary").waitFor();
        await waitStepDetached(page);
        assert.equal(
            await page.getByTestId("answer-summary").getAttribute("data-answer"),
            "exclude"
        );
        const recorded = await storedGame(page);
        assert.equal(recorded.clues.length, 1);
        assert.equal(recorded.clues[0].kind, "thermometer");
        assert.equal(recorded.clues[0].answer, "exclude");
        assert.equal(recorded.clues[0].thermometer?.target, 2);
        assert.equal(recorded.pendingQuestions.length, 1, "sharing earlier is untouched");
        assert.equal(await storedDraft(page), null);
        assert.equal(
            (await page.getByTestId("remaining-percent").innerText()).startsWith("100%"),
            false,
            "recording the answer narrows the remaining area"
        );
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("Thermometer phone Close keeps the draft, footer Discard clears it, and crosshair placement reaches preview", { timeout: 75_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 390, height: 844 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);
        await openThermometer(page);
        await waitEnabled(page, "thermometer-distance-continue");
        await page.getByTestId("thermometer-distance-continue").click();
        await advance(page);
        await waitStep(page, "start");

        assert.equal(await visibleShellExitCount(page), 1, "single shell exit stays visible");
        assert.equal(await page.getByTestId("thermometer-discard-draft").innerText(), "Discard draft");
        const collapse = page.getByTestId("seeker-panel-collapse");
        const close = page.getByTestId("clue-panel-close");
        assert.equal(await collapse.isVisible(), true);
        assert.equal(await close.isVisible(), true);
        assert.notEqual(
            await collapse.getAttribute("aria-label"),
            await close.getAttribute("aria-label"),
            "collapse remains separate from Close"
        );

        await close.click();
        await advance(page);
        await waitStepDetached(page);
        const draft = await storedDraft(page);
        assert.equal(draft?.kind, "thermometer");
        assert.equal(draft?.target, "1");
        assert.equal(draft?.start !== null && draft?.start !== undefined, true);
        assert.equal((await storedGame(page)).clues.length, 0);

        await openAsk(page);
        await page.getByTestId("draft-banner").waitFor();
        assert.match(await page.getByTestId("draft-banner").innerText(), /Saved draft/i);
        assert.match(await page.getByTestId("draft-banner").innerText(), /Thermometer/i);
        await page.getByTestId("draft-resume").click();
        await advance(page);
        await waitStep(page, "distance");
        assert.equal(await page.getByTestId("thermometer-target-input").inputValue(), "1");
        assert.equal(
            await page
                .locator('[data-testid="thermometer-target"][data-target-miles="1"]')
                .getAttribute("aria-pressed"),
            "true"
        );

        // Footer Discard clears the draft and exits.
        await page.getByTestId("thermometer-discard-draft").click();
        await advance(page);
        await waitStepDetached(page);
        assert.equal(await storedDraft(page), null);
        await openAsk(page);
        assert.equal(await page.getByTestId("draft-banner").count(), 0);

        // A fresh phone walk uses the crosshair instead of a raw map tap.
        await page.getByTestId("ask-thermometer").click();
        await advance(page);
        await waitStep(page, "distance");
        await waitForStartCaptured(page);
        await page
            .locator('[data-testid="thermometer-target"][data-target-miles="0.5"]')
            .click();
        await advance(page);
        await waitStep(page, "start");
        await page.waitForFunction(() => {
            return document
                .querySelector('[data-testid="thermometer-start-status"]')
                ?.textContent?.includes("37.77490");
        });
        await waitEnabled(page, "thermometer-confirm-start");
        await page.getByTestId("thermometer-confirm-start").click();
        await advance(page);
        await waitStep(page, "finish");
        await page.getByTestId("thermometer-place-finish").click();
        await page.getByTestId("thermometer-crosshair").waitFor();
        await page.getByTestId("thermometer-confirm-crosshair").waitFor();
        const mapY = await page.evaluate(() => {
            const sheetTop = document.querySelector('[data-testid="clue-panel-body"]')
                ?.getBoundingClientRect().top ?? 180;
            return Math.max(36, Math.min(100, sheetTop - 32));
        });
        await page.mouse.move(195, mapY);
        await page.mouse.down();
        await page.mouse.move(240, mapY + 45, { steps: 6 });
        await page.mouse.up();
        await advance(page);
        await page.getByTestId("thermometer-confirm-crosshair").click();
        await advance(page);
        await waitStep(page, "preview");
        await page.getByTestId("thermometer-outcomes").waitFor();
        assert.match(await page.locator(`${THERMO} h3`).innerText(), /Preview question/);
        assert.equal(await page.getByTestId("thermometer-crosshair").count(), 0);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("Thermometer live walk preserves progress, explicit confirmation, adjustment, close/reopen and cancel", { timeout: 90_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 800, height: 600 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);
        await openThermometer(page);
        await page
            .locator('[data-testid="thermometer-target"][data-target-miles="0.5"]')
            .click();
        await advance(page);
        await waitStep(page, "start");
        await waitEnabled(page, "thermometer-start-walk");
        await page.getByTestId("thermometer-start-walk").click();
        await advance(page);
        await waitStep(page, "finish");

        const started = await storedWalk(page);
        assert.ok(started, "starting a walk stores the active walk");
        assert.equal(started.target, "0.5");
        assert.equal(started.finishConfirmed, false);
        assert.ok(Math.abs(started.start.latitude - CENTER.latitude) < 1e-9);
        assert.ok(Math.abs(started.start.longitude - CENTER.longitude) < 1e-9);
        assert.equal(await storedDraft(page), null, "a live walk leaves the draft slot free");
        await page.getByTestId("thermometer-progress").waitFor();
        assert.match(
            await page.getByTestId("thermometer-progress").innerText(),
            /Live progress · straight line/i
        );
        assert.match(await page.locator(`${THERMO} h3`).innerText(), /Confirm the finish/);
        assert.equal(await page.getByTestId("thermometer-cancel-walk").innerText(), "Cancel walk");
        assert.equal(await page.getByTestId("thermometer-discard-draft").count(), 0);
        assert.equal(await page.getByTestId("thermometer-confirm-finish").isVisible(), true);
        assert.equal(
            await page.getByTestId("thermometer-confirm-hint").innerText(),
            "Confirm the finish to enable answers."
        );
        assert.equal(await page.getByTestId("thermometer-target-reached").count(), 0);

        // Straight-line displacement grows from live fixes but never auto-confirms.
        await emitGeolocation(page, NEAR);
        await page.waitForFunction(({ key, point }) => {
            const raw = localStorage.getItem(key);
            if (!raw) return false;
            const walk = JSON.parse(raw) as {
                finish: { latitude: number; longitude: number } | null;
                finishSource: string;
            };
            return Boolean(
                walk.finish &&
                    walk.finishSource === "live" &&
                    Math.abs(walk.finish.latitude - point.latitude) < 1e-9 &&
                    Math.abs(walk.finish.longitude - point.longitude) < 1e-9
            );
        }, { key: ACTIVE_WALK_STORAGE_KEY, point: NEAR });
        await advance(page);
        await waitEnabled(page, "thermometer-confirm-finish");
        const nearWalk = await storedWalk(page);
        assert.equal(nearWalk?.finishConfirmed, false);
        assert.match(
            await page.getByTestId("thermometer-progress").innerText(),
            /of 0\.5 mi[\s\S]*% of the target/
        );
        assert.equal(await page.getByTestId("thermometer-target-reached").count(), 0);
        assert.equal(
            await page.getByTestId("thermometer-confirm-hint").innerText(),
            "Confirm the finish to enable answers."
        );

        // Doubling back to the start removes progress and is invalid as an endpoint pair.
        await emitGeolocation(page, CENTER);
        await page.waitForFunction(({ key, point }) => {
            const raw = localStorage.getItem(key);
            if (!raw) return false;
            const walk = JSON.parse(raw) as {
                finish: { latitude: number; longitude: number } | null;
            };
            return Boolean(
                walk.finish &&
                    Math.abs(walk.finish.latitude - point.latitude) < 1e-9 &&
                    Math.abs(walk.finish.longitude - point.longitude) < 1e-9
            );
        }, { key: ACTIVE_WALK_STORAGE_KEY, point: CENTER });
        await advance(page);
        assert.match(await page.getByTestId("thermometer-progress").innerText(), /0\.00 mi of 0\.5 mi/);
        assert.match(await page.getByTestId("thermometer-error").innerText(), /different points/i);
        assert.equal(await page.getByTestId("thermometer-target-reached").count(), 0);
        assert.equal(await page.getByTestId("thermometer-confirm-finish").isEnabled(), false);

        // Crossing the target only shows a cue; confirmation is still explicit.
        await emitGeolocation(page, FAR);
        await page.getByTestId("thermometer-target-reached").waitFor();
        await advance(page);
        assert.equal(
            await page.getByTestId("thermometer-target-reached").innerText(),
            "Target reached."
        );
        const farWalk = await storedWalk(page);
        assert.equal(farWalk?.finishConfirmed, false);
        assert.ok(
            (await page.getByTestId("thermometer-progress").innerText()).includes("0.5 mi"),
            "progress reflects the live displacement"
        );
        assert.equal(await page.getByTestId("thermometer-confirm-finish").isEnabled(), true);

        await page.getByTestId("thermometer-confirm-finish").click();
        await advance(page);
        await waitStep(page, "preview");
        const confirmed = await storedWalk(page);
        assert.equal(confirmed?.finishConfirmed, true);
        assert.equal(await page.getByTestId("thermometer-progress").isVisible(), true);
        assert.equal(await page.getByTestId("thermometer-target-reached").count(), 0);
        assert.equal(await page.getByTestId("thermometer-confirm-hint").count(), 0);
        assert.equal(await page.getByTestId("thermometer-adjust-finish").isVisible(), true);
        assert.equal(await page.getByTestId("thermometer-cancel-walk").innerText(), "Cancel walk");
        assert.equal(await page.getByTestId("thermometer-preview-keep").isVisible(), true);
        assert.equal(await page.getByTestId("guided-preview-continue").isEnabled(), true);

        // Adjusting the finish drops confirmation and makes the point manual.
        await page.getByTestId("thermometer-adjust-finish").click();
        await advance(page);
        await waitStep(page, "finish");
        const adjusted = await storedWalk(page);
        assert.equal(adjusted?.finishConfirmed, false);
        assert.equal(adjusted?.finishSource, "manual");
        assert.equal(await page.getByTestId("thermometer-confirm-finish").isVisible(), true);
        assert.equal(
            await page.getByTestId("thermometer-directions").innerText(),
            "Tracking your walk."
        );
        const adjustedProgress = await page.getByTestId("thermometer-progress").innerText();
        await emitGeolocation(page, NEAR);
        await advance(page);
        const afterLaterFix = await storedWalk(page);
        assert.deepEqual(afterLaterFix?.finish, adjusted?.finish, "later fixes do not move a manual finish");
        assert.equal(
            await page.getByTestId("thermometer-progress").innerText(),
            adjustedProgress
        );
        await page.getByTestId("thermometer-confirm-finish").click();
        await advance(page);
        await waitStep(page, "preview");

        // Closing keeps the confirmed walk; reopening returns straight to Preview.
        // At the desktop viewport the shell uses the floating Close key, not the
        // header close button; select whichever close is rendered.
        await page
            .locator('[data-testid="clue-panel-close"], [data-testid="nav-ask"][data-control="close"]')
            .click();
        await advance(page);
        await waitStepDetached(page);
        assert.equal((await storedWalk(page))?.finishConfirmed, true);
        await openAsk(page);
        await page.getByTestId("ask-thermometer").click();
        await advance(page);
        await waitStep(page, "preview");
        assert.equal(await page.getByTestId("thermometer-adjust-finish").isVisible(), true);
        assert.equal(await page.getByTestId("thermometer-cancel-walk").innerText(), "Cancel walk");
        assert.equal(await page.getByTestId("draft-banner").count(), 0);

        // Set-aside is offered for the confirmed walk; Cancel walk removes the walk.
        await page.getByTestId("guided-preview-continue").click();
        await advance(page);
        await waitStep(page, "actions");
        assert.equal(await page.getByTestId("thermometer-set-aside").isEnabled(), true);
        await page.getByTestId("thermometer-cancel-walk").click();
        await advance(page);
        await waitStep(page, "distance");
        assert.equal(await storedWalk(page), null);
        assert.equal(await page.getByTestId("thermometer-cancel-walk").count(), 0);
        assert.equal(await page.getByTestId("thermometer-discard-draft").innerText(), "Discard draft");
        assert.equal((await storedGame(page)).clues.length, 0);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("Thermometer preview distinguishes editing a clue, correcting a pending question, and continuing", { timeout: 90_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 800, height: 600 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);
        await openThermometerManualPreview(page, 1);
        await page.getByTestId("guided-preview-continue").click();
        await advance(page);
        await waitStep(page, "actions");
        await page.getByTestId("record-manually").click();
        await advance(page);
        await waitStep(page, "manual");
        await page.getByTestId("guided-manual-keep").click();
        await advance(page);
        await waitStep(page, "confirm");
        await page.getByTestId("thermometer-save-hotter").click();
        await advance(page);
        await page.getByTestId("answer-summary").waitFor();
        await waitStepDetached(page);
        const recorded = (await storedGame(page)).clues[0];
        assert.ok(recorded);
        const clueId = recorded.id;
        const answeredAt = recorded.answeredAt;
        const originalThermo = recorded.thermometer;
        assert.equal(originalThermo?.target, 1);

        // Editing a recorded walk opens on Distance and returns to Preview with Save only.
        await page.getByTestId("nav-clues").click();
        await advance(page);
        await page.getByTestId("clue-row").first().waitFor();
        await page.getByTestId("clue-row").first().getByTestId("clue-edit").click();
        await advance(page);
        await waitStep(page, "distance");
        assert.equal(await page.getByTestId("thermometer-target-input").inputValue(), "1");
        await page
            .locator('[data-testid="thermometer-target"][data-target-miles="2"]')
            .click();
        await advance(page);
        await waitStep(page, "preview");
        assert.equal(await page.getByTestId("thermometer-save-edits").isVisible(), true);
        assert.equal(await page.getByTestId("thermometer-save-edits").isEnabled(), true);
        assert.equal(await page.getByTestId("guided-preview-continue").count(), 0);
        assert.equal(await page.getByTestId("thermometer-replace-pending").count(), 0);
        assert.equal(await page.getByTestId("thermometer-cancel-edit").innerText(), "Cancel edit");
        // Editing copy appears on the earlier endpoint steps when navigated back.
        await page.getByRole("button", { name: "Edit Start", exact: true }).click();
        await advance(page);
        await waitStep(page, "start");
        assert.equal(
            await page.getByTestId("thermometer-directions").innerText(),
            "Correct the recorded walk and target."
        );
        await page.getByTestId("thermometer-cancel-edit").click();
        await advance(page);
        await page.locator(`${SHEET}[data-panel-view="clues"]`).waitFor();
        let clues = (await storedGame(page)).clues;
        assert.equal(clues.length, 1);
        assert.equal(clues[0].id, clueId);
        assert.equal(clues[0].answer, "keep");
        assert.equal(clues[0].answeredAt, answeredAt);
        assert.deepEqual(clues[0].thermometer, originalThermo);

        // Saving edits keeps identity and order while correcting the target.
        await page.getByTestId("clue-row").first().getByTestId("clue-edit").click();
        await advance(page);
        await waitStep(page, "distance");
        await page
            .locator('[data-testid="thermometer-target"][data-target-miles="2"]')
            .click();
        await advance(page);
        await waitStep(page, "preview");
        await page.getByTestId("thermometer-save-edits").click();
        await advance(page);
        await page.locator(`${SHEET}[data-panel-view="clues"]`).waitFor();
        clues = (await storedGame(page)).clues;
        assert.equal(clues.length, 1);
        assert.equal(clues[0].id, clueId);
        assert.equal(clues[0].answer, "keep");
        assert.equal(clues[0].answeredAt, answeredAt);
        assert.equal(clues[0].thermometer?.target, 2);
        assert.deepEqual(clues[0].thermometer?.start, originalThermo?.start);
        assert.deepEqual(clues[0].thermometer?.finish, originalThermo?.finish);

        // A pending Thermometer question opens correction with Replace and Cancel correction.
        await openThermometerManualPreview(page, 1);
        await page.getByTestId("guided-preview-continue").click();
        await advance(page);
        await waitStep(page, "actions");
        await page.getByTestId("thermometer-set-aside").click();
        await advance(page);
        await waitStepDetached(page);
        await page.getByTestId("pending-indicator").waitFor();
        const pendingBefore = (await storedGame(page)).pendingQuestions[0];
        assert.ok(pendingBefore);

        await page.getByTestId("pending-indicator").click();
        await advance(page);
        await page.locator(SHEET).waitFor();
        await page.getByTestId("pending-open").first().click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        await page.getByTestId("pending-correct").click();
        await advance(page);
        await waitStep(page, "distance");
        assert.equal(await page.getByTestId("thermometer-target-input").inputValue(), "1");
        await page
            .locator('[data-testid="thermometer-target"][data-target-miles="0.5"]')
            .click();
        await advance(page);
        await waitStep(page, "preview");
        assert.equal(await page.getByTestId("thermometer-replace-pending").isVisible(), true);
        assert.equal(await page.getByTestId("thermometer-replace-pending").isEnabled(), true);
        assert.equal(await page.getByTestId("guided-preview-continue").count(), 0);
        assert.equal(await page.getByTestId("thermometer-save-edits").count(), 0);
        assert.equal(
            await page.getByTestId("thermometer-cancel-correction").innerText(),
            "Cancel correction"
        );
        await page.getByRole("button", { name: "Edit Start", exact: true }).click();
        await advance(page);
        await waitStep(page, "start");
        assert.equal(
            await page.getByTestId("thermometer-directions").innerText(),
            "Correct the awaiting walk."
        );

        // Cancel correction restores the original pending question.
        await page.getByTestId("thermometer-cancel-correction").click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        let pending = (await storedGame(page)).pendingQuestions;
        assert.equal(pending.length, 1);
        assert.equal(pending[0].id, pendingBefore.id);
        assert.equal((await storedGame(page)).clues.length, 1);

        // Re-open the correction, change the target and replace the question.
        await page.getByTestId("pending-correct").click();
        await advance(page);
        await waitStep(page, "distance");
        await page
            .locator('[data-testid="thermometer-target"][data-target-miles="2"]')
            .click();
        await advance(page);
        await waitStep(page, "preview");
        await waitEnabled(page, "thermometer-replace-pending");
        await page.getByTestId("thermometer-replace-pending").click();
        await advance(page);
        await page.getByTestId("pending-replacement-notice").waitFor();
        assert.match(
            await page.getByTestId("pending-replacement-notice").innerText(),
            /Tell the Hider to use the new link/
        );
        pending = (await storedGame(page)).pendingQuestions;
        assert.equal(pending.length, 1);
        assert.notEqual(pending[0].id, pendingBefore.id);
        assert.equal(pending[0].question.kind, "thermometer");
        assert.equal(pending[0].question.thermometer?.target, 2);
        assert.equal((await storedGame(page)).clues.length, 1);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
