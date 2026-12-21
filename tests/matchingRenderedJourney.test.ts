import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";

import { MapStatus } from "../src/consts/mapLayers.ts";
import { DRAFT_STORAGE_KEY } from "../src/utils/questionDraft.ts";
import { SAVE_DELAY_MS, launchPage } from "./thermometerHost.ts";
import {
    advance,
    questionFromMessage,
    shareHandoff,
    waitEnabled,
} from "./seekerRenderedHelpers.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };
const STATE_KEY = "jetlag-helper-state";
const SHEET = '[data-testid="clue-panel-body"]';
const MATCHING = '[data-testid="matching-panel"]';
const HOSPITALS = MapStatus.HOSPITALS;
const LIBRARIES = MapStatus.LIBRARIES;

type StoredGame = {
    clues: Array<{
        id: string;
        kind: string;
        label: string;
        answer: string;
        answeredAt?: string;
        matching?: { category?: number; sourceKey?: string; label?: string };
    }>;
    pendingQuestions: Array<{
        id: string;
        question: {
            kind: string;
            label?: string;
            matching?: { category?: number };
        };
    }>;
};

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

async function storedDraft(page: Page) {
    return page.evaluate((key) => {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) as {
            kind?: string;
            category?: number | null;
            anchor?: { longitude: number; latitude: number } | null;
            selection?: { sourceKey: string; label: string } | null;
        } : null;
    }, DRAFT_STORAGE_KEY);
}

async function openAsk(page: Page) {
    await page.getByTestId("nav-ask").click();
    await advance(page);
    await page.getByTestId("ask-panel").waitFor();
}

async function openMatching(page: Page) {
    await openAsk(page);
    await page.getByTestId("ask-matching").click();
    await advance(page);
    await page.locator(`${MATCHING}[data-guided-step="category"]`).waitFor();
    // The opening location is captured once as the proposed point.
    await page.waitForFunction((selector) => {
        const root = document.querySelector(selector);
        return Boolean(root?.getAttribute("data-anchor"));
    }, MATCHING);
}

async function waitStep(page: Page, step: string) {
    await page.locator(`${MATCHING}[data-guided-step="${step}"]`).waitFor();
}

async function chooseCategory(page: Page, category: number) {
    await page
        .locator(`[data-testid="matching-category"][data-category="${category}"]`)
        .click();
    await advance(page);
    await waitStep(page, "selection");
}

async function confirmSelectionToPreview(page: Page) {
    await waitEnabled(page, "matching-confirm-selection");
    await page.getByTestId("matching-confirm-selection").click();
    await advance(page);
    await waitStep(page, "preview");
}

async function openMatchingPreview(page: Page, category: number): Promise<string> {
    await openMatching(page);
    await chooseCategory(page, category);
    await page.getByTestId("matching-selection-name").waitFor();
    const selectedName = (await page.getByTestId("matching-selection-name").innerText()).trim();
    await confirmSelectionToPreview(page);
    return selectedName;
}

async function waitStepDetached(page: Page) {
    await page.locator(SHEET).waitFor({ state: "detached" });
}

async function trailState(page: Page) {
    return page
        .locator(`${MATCHING} ol[aria-label="Progress"] > li`)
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

test("Matching progress trail, back/edit navigation and preview content pin the rendered journey", { timeout: 60_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 390, height: 844 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);
        await openMatching(page);

        assert.equal(
            await page.locator(SHEET).getAttribute("data-panel-view"),
            "matching"
        );
        assert.equal(await page.locator(MATCHING).getAttribute("data-category"), "");
        assert.equal(await page.locator(MATCHING).getAttribute("data-district"), "false");
        assert.equal(await page.locator(MATCHING).getAttribute("data-selection"), "");
        const initialAnchor = await page.locator(MATCHING).getAttribute("data-anchor");
        assert.ok(initialAnchor, "opening location pins the search point");

        assert.deepEqual(await trailState(page), [
            { label: "Category", current: "step", edit: false },
            { label: "Landmark", current: null, edit: false },
            { label: "Preview", current: null, edit: false },
        ]);
        assert.match(
            await page.locator(`${MATCHING} h3`).innerText(),
            /1\/3[\s\S]*Choose a category/
        );
        assert.equal(await page.getByTestId("matching-directions").count(), 0);
        assert.equal(await page.getByTestId("matching-selection").count(), 0);
        assert.equal(await page.getByTestId("matching-category-search").count(), 1);

        await chooseCategory(page, HOSPITALS);
        await page.getByTestId("matching-selection-name").waitFor();
        const selectedName = (await page.getByTestId("matching-selection-name").innerText()).trim();
        assert.ok(selectedName.length > 0, "a landmark is proposed");

        assert.equal(
            await page.locator(MATCHING).getAttribute("data-category"),
            String(HOSPITALS)
        );
        assert.equal(await page.locator(MATCHING).getAttribute("data-district"), "false");
        assert.equal(await page.locator(MATCHING).getAttribute("data-overridden"), "false");
        assert.equal(await page.locator(MATCHING).getAttribute("data-anchor"), initialAnchor);
        assert.deepEqual(await trailState(page), [
            { label: "Edit Category", current: null, edit: true },
            { label: "Landmark", current: "step", edit: false },
            { label: "Preview", current: null, edit: false },
        ]);
        assert.match(
            await page.locator(`${MATCHING} h3`).innerText(),
            /2\/3[\s\S]*Choose the landmark/
        );
        assert.equal(await page.getByTestId("matching-directions").innerText(), "Confirm the nearest landmark.");
        assert.equal(
            await page.getByTestId("matching-location-status").innerText(),
            "Region highlighted."
        );
        assert.equal(
            await page.getByTestId("matching-location-status").getAttribute("data-status"),
            "available"
        );
        assert.match(await page.getByTestId("matching-selection").innerText(), /Nearest landmark/i);
        assert.match(
            await page.getByTestId("matching-selection-distance").innerText(),
            /(?:\d+(?:\.\d+)? mi|Distance unknown)/
        );
        assert.match(await page.getByTestId("matching-pick-map").innerText(), /Move point/);
        assert.match(
            await page.getByTestId("matching-confirm-selection").innerText(),
            /Confirm landmark/
        );
        assert.equal(await page.getByTestId("matching-discard-draft").innerText(), "Discard draft");
        assert.equal(await visibleShellExitCount(page), 1, "single shell exit stays visible");
        const collapse = page.getByTestId("seeker-panel-collapse");
        const close = page.getByTestId("clue-panel-close");
        assert.equal(await collapse.isVisible(), true);
        assert.equal(await close.isVisible(), true);
        assert.notEqual(
            await collapse.getAttribute("aria-label"),
            await close.getAttribute("aria-label"),
            "collapse remains separate from Close"
        );

        // Back navigation from selection keeps the category and proposed landmark.
        await page.getByRole("button", { name: "Edit Category", exact: true }).click();
        await advance(page);
        await waitStep(page, "category");
        assert.equal(
            await page
                .locator(`[data-testid="matching-category"][data-category="${HOSPITALS}"]`)
                .getAttribute("aria-pressed"),
            "true"
        );
        assert.equal(await page.getByTestId("matching-selection").count(), 0);
        assert.equal(
            await page.locator(MATCHING).getAttribute("data-category"),
            String(HOSPITALS)
        );
        await chooseCategory(page, HOSPITALS);
        await page.getByTestId("matching-selection-name").waitFor();
        assert.equal(
            (await page.getByTestId("matching-selection-name").innerText()).trim(),
            selectedName,
            "returning from Category keeps the selection"
        );

        await confirmSelectionToPreview(page);
        assert.deepEqual(await trailState(page), [
            { label: "Edit Category", current: null, edit: true },
            { label: "Edit Landmark", current: null, edit: true },
            { label: "Preview", current: "step", edit: false },
        ]);
        assert.match(
            await page.locator(`${MATCHING} h3`).innerText(),
            /3\/3[\s\S]*Preview question/
        );
        const previewQuestion =
            `Is the Hider in the same landmark region as ${selectedName}?`;
        assert.match(
            await page.getByTestId("matching-panel").innerText(),
            new RegExp(previewQuestion.replace("?", "\\?"))
        );
        const outcomes = page.getByTestId("matching-outcomes");
        await outcomes.waitFor();
        assert.equal(
            await outcomes.getAttribute("role"),
            "group"
        );
        assert.equal(
            await outcomes.getAttribute("aria-label"),
            "Preview each answer without recording it"
        );
        assert.match(
            await page.getByTestId("matching-preview-keep").innerText(),
            /Same[\s\S]*remains/i
        );
        assert.match(
            await page.getByTestId("matching-preview-exclude").innerText(),
            /Different[\s\S]*remains/i
        );
        assert.equal(
            await page.getByTestId("matching-preview-keep").getAttribute("aria-pressed"),
            "true"
        );
        assert.equal(
            await page.getByTestId("matching-preview-exclude").getAttribute("aria-pressed"),
            "false"
        );
        assert.equal(
            await page.getByTestId("matching-preview-note").innerText(),
            "Tap an outcome to preview it."
        );
        assert.equal(await page.getByTestId("guided-preview-continue").isEnabled(), true);
        assert.equal(await page.getByTestId("guided-actions").count(), 0);
        assert.equal(await page.getByTestId("record-manually").count(), 0);
        assert.equal(await page.getByTestId("text-handoff-share").count(), 0);

        // Preview edits return to the earlier step without losing the question.
        await page.getByRole("button", { name: "Edit Landmark", exact: true }).click();
        await advance(page);
        await waitStep(page, "selection");
        assert.equal(
            (await page.getByTestId("matching-selection-name").innerText()).trim(),
            selectedName
        );
        await confirmSelectionToPreview(page);
        await page.getByRole("button", { name: "Edit Category", exact: true }).click();
        await advance(page);
        await waitStep(page, "category");
        assert.equal(
            await page
                .locator(`[data-testid="matching-category"][data-category="${HOSPITALS}"]`)
                .getAttribute("aria-pressed"),
            "true"
        );
        await chooseCategory(page, HOSPITALS);
        await page.getByTestId("matching-selection-name").waitFor();
        assert.equal(
            (await page.getByTestId("matching-selection-name").innerText()).trim(),
            selectedName
        );
        await confirmSelectionToPreview(page);

        // Browsing outcomes is reversible and records nothing.
        await page.getByTestId("matching-preview-exclude").click();
        await advance(page);
        assert.equal(
            await page.getByTestId("matching-preview-exclude").getAttribute("aria-pressed"),
            "true"
        );
        assert.equal(
            await page.getByTestId("matching-preview-keep").getAttribute("aria-pressed"),
            "false"
        );
        assert.equal((await storedGame(page)).clues.length, 0);
        assert.match(await page.getByTestId("remaining-percent").innerText(), /^100%/);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("Matching finalization shares a question or records a manual answer with the previewed impact", { timeout: 75_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 800, height: 600 },
        handoff: "available",
        clipboard: "allow",
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);
        const firstSelection = await openMatchingPreview(page, HOSPITALS);
        const previewQuestion =
            `Is the Hider in the same landmark region as ${firstSelection}?`;
        await page.getByTestId("matching-preview-keep").click();
        await advance(page);
        assert.equal(await page.getByTestId("guided-preview-continue").isEnabled(), true);
        await page.getByTestId("guided-preview-continue").click();
        await advance(page);
        await waitStep(page, "actions");

        await page.getByTestId("guided-actions").waitFor();
        assert.equal(await page.getByTestId("matching-outcomes").count(), 0);
        assert.equal(await page.locator(`${MATCHING} ol[aria-label="Progress"]`).count(), 0);
        assert.match(
            await page.locator(`${MATCHING} h3`).innerText(),
            /Choose an action/
        );
        assert.equal(
            await page.getByRole("button", { name: "Back to Preview", exact: true }).count(),
            1
        );
        assert.match(await page.getByTestId("guided-open-share").innerText(), /Share question/);
        assert.match(
            await page.getByTestId("record-manually").innerText(),
            /Record answer myself/
        );
        assert.match(await page.getByTestId("matching-save-pending").innerText(), /Save for later/);
        assert.equal(await page.getByTestId("matching-discard-draft").innerText(), "Discard draft");
        assert.equal((await storedGame(page)).clues.length, 0);

        await page.getByTestId("guided-open-share").click();
        await advance(page);
        await waitStep(page, "share");
        await page.getByTestId("guided-share").waitFor();
        assert.match(
            await page.getByTestId("guided-share").innerText(),
            new RegExp(previewQuestion.replace("?", "\\?"))
        );
        assert.match(
            await page.locator(`${MATCHING} h3`).innerText(),
            /Share question/
        );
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
        assert.equal(linkObj.question.kind, "matching");
        if (linkObj.question.kind !== "matching") return;
        assert.equal(linkObj.question.category, HOSPITALS);
        assert.equal(linkObj.question.selection.type, "landmark");
        assert.equal(linkObj.question.selection.name, firstSelection);
        const afterShare = await storedGame(page);
        assert.equal(afterShare.pendingQuestions.length, 1);
        assert.equal(afterShare.pendingQuestions[0].id, linkObj.reference);
        assert.equal(afterShare.clues.length, 0);
        assert.equal(await storedDraft(page), null);

        await page.getByTestId("pending-panel-close").click();
        await page.getByTestId("pending-indicator").waitFor();
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "1"
        );

        // A second Matching question records Different manually after showing impact.
        const secondSelection = await openMatchingPreview(page, LIBRARIES);
        const secondQuestion =
            `Is the Hider in the same landmark region as ${secondSelection}?`;
        const excludeShare = (
            await page.getByTestId("matching-preview-exclude").locator("strong").innerText()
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
            new RegExp(secondQuestion.replace("?", "\\?"))
        );
        assert.equal(
            await page.getByRole("button", { name: "Back to Action", exact: true }).count(),
            1
        );
        assert.match(await page.getByTestId("guided-manual-keep").innerText(), /^Same$/i);
        assert.match(await page.getByTestId("guided-manual-exclude").innerText(), /^Different$/i);
        assert.equal(await page.getByTestId("guided-confirm").count(), 0);
        assert.equal(await page.getByTestId("matching-save-exclude").count(), 0);

        await page.getByTestId("guided-manual-exclude").click();
        await advance(page);
        await waitStep(page, "confirm");
        await page.getByTestId("guided-confirm").waitFor();
        assert.match(
            await page.locator(`${MATCHING} h3`).innerText(),
            /Confirm the answer/
        );
        assert.equal(
            await page.getByRole("button", { name: "Back to Answer", exact: true }).count(),
            1
        );
        assert.equal(await page.getByTestId("guided-confirm-answer").innerText(), "Different");
        assert.match(
            await page.getByTestId("guided-confirm-impact").innerText(),
            /Map effect[\s\S]*remains/i
        );
        assert.equal(
            await page.getByTestId("guided-confirm-impact").innerText().then((text) =>
                text.includes(excludeShare)
            ),
            true,
            "impact summary shows the previewed Different share"
        );
        const record = page.getByTestId("matching-save-exclude");
        assert.match(await record.innerText(), /Record answer · Different/);
        assert.equal(await record.isEnabled(), true);
        assert.equal((await storedGame(page)).clues.length, 0);
        assert.equal(await storedDraft(page) !== null, true);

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
        assert.equal(recorded.clues[0].kind, "matching");
        assert.equal(recorded.clues[0].answer, "exclude");
        assert.equal(recorded.clues[0].label, secondSelection);
        assert.equal(recorded.clues[0].matching?.category, LIBRARIES);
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

test("Matching Close preserves the draft while footer Discard clears it and Save for later queues it", { timeout: 60_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 390, height: 844 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);
        await openMatching(page);
        await chooseCategory(page, HOSPITALS);
        await page.getByTestId("matching-selection-name").waitFor();
        const selectionName = (await page.getByTestId("matching-selection-name").innerText()).trim();
        const anchor = await page.locator(MATCHING).getAttribute("data-anchor");
        const selectionKey = await page.locator(MATCHING).getAttribute("data-selection");

        assert.equal(await visibleShellExitCount(page), 1);
        assert.equal(await page.getByTestId("matching-discard-draft").innerText(), "Discard draft");
        assert.equal(await page.getByTestId("seeker-panel-collapse").isVisible(), true);
        assert.equal(await page.getByTestId("clue-panel-close").isVisible(), true);

        await page.getByTestId("clue-panel-close").click();
        await advance(page);
        await waitStepDetached(page);
        const savedDraft = await storedDraft(page);
        assert.equal(savedDraft?.kind, "matching");
        assert.equal(savedDraft?.category, HOSPITALS);
        assert.equal(savedDraft?.anchor !== null && savedDraft?.anchor !== undefined, true);
        assert.equal(savedDraft?.selection?.sourceKey, selectionKey);
        assert.equal(savedDraft?.selection?.label, selectionName);
        assert.equal((await storedGame(page)).clues.length, 0);
        assert.equal((await storedGame(page)).pendingQuestions.length, 0);

        await openAsk(page);
        await page.getByTestId("draft-banner").waitFor();
        assert.match(await page.getByTestId("draft-banner").innerText(), /Saved draft/i);
        assert.match(await page.getByTestId("draft-banner").innerText(), /Matching/i);
        await page.getByTestId("draft-resume").click();
        await advance(page);
        await waitStep(page, "category");
        assert.equal(
            await page
                .locator(`[data-testid="matching-category"][data-category="${HOSPITALS}"]`)
                .getAttribute("aria-pressed"),
            "true"
        );
        await chooseCategory(page, HOSPITALS);
        await page.getByTestId("matching-selection-name").waitFor();
        assert.equal(
            (await page.getByTestId("matching-selection-name").innerText()).trim(),
            selectionName
        );
        assert.equal(await page.locator(MATCHING).getAttribute("data-anchor"), anchor);
        assert.equal(await page.locator(MATCHING).getAttribute("data-selection"), selectionKey);

        // Footer Discard is the explicit destructive exit.
        await page.getByTestId("matching-discard-draft").click();
        await advance(page);
        await waitStepDetached(page);
        assert.equal(await storedDraft(page), null);
        assert.equal((await storedGame(page)).clues.length, 0);
        await openAsk(page);
        assert.equal(await page.getByTestId("draft-banner").count(), 0);
        assert.equal(await page.getByTestId("draft-resume").count(), 0);

        // Save for later freezes the configured question without recording a clue.
        await page.getByTestId("ask-matching").click();
        await advance(page);
        await waitStep(page, "category");
        await page.waitForFunction((selector) => {
            const root = document.querySelector(selector);
            return Boolean(root?.getAttribute("data-anchor"));
        }, MATCHING);
        await chooseCategory(page, HOSPITALS);
        await page.getByTestId("matching-selection-name").waitFor();
        await confirmSelectionToPreview(page);
        await page.getByTestId("guided-preview-continue").click();
        await advance(page);
        await waitStep(page, "actions");
        await waitEnabled(page, "matching-save-pending");
        await page.getByTestId("matching-save-pending").click();
        await advance(page);
        await waitStepDetached(page);
        await page.getByTestId("pending-indicator").waitFor();
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "1"
        );
        const afterSetAside = await storedGame(page);
        assert.equal(afterSetAside.clues.length, 0);
        assert.equal(afterSetAside.pendingQuestions.length, 1);
        assert.equal(afterSetAside.pendingQuestions[0].question.kind, "matching");
        assert.equal(await storedDraft(page), null);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("Matching preview distinguishes editing a clue, correcting a pending question, and continuing", { timeout: 90_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 800, height: 600 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);
        const originalName = await openMatchingPreview(page, HOSPITALS);
        await page.getByTestId("guided-preview-continue").click();
        await advance(page);
        await waitStep(page, "actions");
        await page.getByTestId("record-manually").click();
        await advance(page);
        await waitStep(page, "manual");
        await page.getByTestId("guided-manual-keep").click();
        await advance(page);
        await waitStep(page, "confirm");
        await page.getByTestId("matching-save-keep").click();
        await advance(page);
        await page.getByTestId("answer-summary").waitFor();
        await waitStepDetached(page);
        const recorded = (await storedGame(page)).clues[0];
        assert.ok(recorded);
        const clueId = recorded.id;
        const answeredAt = recorded.answeredAt;

        // Editing a recorded clue opens the same preview with Save changes only.
        await page.getByTestId("nav-clues").click();
        await advance(page);
        await page.getByTestId("clue-row").first().waitFor();
        await page.getByTestId("clue-row").first().getByTestId("clue-edit").click();
        await advance(page);
        await waitStep(page, "category");
        assert.equal(
            await page
                .locator(`[data-testid="matching-category"][data-category="${HOSPITALS}"]`)
                .getAttribute("aria-pressed"),
            "true"
        );
        await chooseCategory(page, LIBRARIES);
        await page.getByTestId("matching-selection-name").waitFor();
        assert.equal(
            await page.getByTestId("matching-directions").innerText(),
            "Correct the recorded question."
        );
        const libraryName = (await page.getByTestId("matching-selection-name").innerText()).trim();
        await confirmSelectionToPreview(page);
        assert.equal(await page.getByTestId("matching-save-edits").isVisible(), true);
        assert.equal(await page.getByTestId("matching-save-edits").isEnabled(), true);
        assert.equal(await page.getByTestId("guided-preview-continue").count(), 0);
        assert.equal(await page.getByTestId("matching-replace-pending").count(), 0);
        assert.equal(await page.getByTestId("matching-cancel-edit").innerText(), "Cancel edit");
        assert.match(
            await page.locator(MATCHING).innerText(),
            new RegExp(
                `Is the Hider in the same landmark region as ${libraryName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\?`
            )
        );

        // Cancel edit restores the original clue untouched.
        await page.getByTestId("matching-cancel-edit").click();
        await advance(page);
        await page.locator(`${SHEET}[data-panel-view="clues"]`).waitFor();
        let clues = (await storedGame(page)).clues;
        assert.equal(clues.length, 1);
        assert.equal(clues[0].id, clueId);
        assert.equal(clues[0].answer, "keep");
        assert.equal(clues[0].answeredAt, answeredAt);
        assert.equal(clues[0].label, originalName);
        assert.equal(clues[0].matching?.category, HOSPITALS);

        // Saving edits keeps identity and order while correcting the category.
        await page.getByTestId("clue-row").first().getByTestId("clue-edit").click();
        await advance(page);
        await waitStep(page, "category");
        await chooseCategory(page, LIBRARIES);
        await page.getByTestId("matching-selection-name").waitFor();
        await confirmSelectionToPreview(page);
        await page.getByTestId("matching-save-edits").click();
        await advance(page);
        await page.locator(`${SHEET}[data-panel-view="clues"]`).waitFor();
        clues = (await storedGame(page)).clues;
        assert.equal(clues.length, 1);
        assert.equal(clues[0].id, clueId);
        assert.equal(clues[0].answer, "keep");
        assert.equal(clues[0].answeredAt, answeredAt);
        assert.equal(clues[0].label, libraryName);
        assert.equal(clues[0].matching?.category, LIBRARIES);

        // A pending Matching question opens correction with Replace and Cancel correction.
        await openMatching(page);
        await chooseCategory(page, HOSPITALS);
        await page.getByTestId("matching-selection-name").waitFor();
        await confirmSelectionToPreview(page);
        await page.getByTestId("guided-preview-continue").click();
        await advance(page);
        await waitStep(page, "actions");
        await page.getByTestId("matching-save-pending").click();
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
        await waitStep(page, "category");
        assert.equal(
            await page
                .locator(`[data-testid="matching-category"][data-category="${HOSPITALS}"]`)
                .getAttribute("aria-pressed"),
            "true"
        );
        await page
            .locator(`[data-testid="matching-category"][data-category="${HOSPITALS}"]`)
            .click();
        await advance(page);
        await waitStep(page, "selection");
        await page.getByTestId("matching-selection-name").waitFor();
        assert.equal(
            await page.getByTestId("matching-directions").innerText(),
            "Correct the awaiting question."
        );
        await confirmSelectionToPreview(page);
        assert.equal(await page.getByTestId("matching-replace-pending").isVisible(), true);
        assert.equal(await page.getByTestId("matching-replace-pending").isEnabled(), true);
        assert.equal(await page.getByTestId("guided-preview-continue").count(), 0);
        assert.equal(await page.getByTestId("matching-save-edits").count(), 0);
        assert.equal(
            await page.getByTestId("matching-cancel-correction").innerText(),
            "Cancel correction"
        );

        // Cancel correction restores the original pending question.
        await page.getByTestId("matching-cancel-correction").click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        let pending = (await storedGame(page)).pendingQuestions;
        assert.equal(pending.length, 1);
        assert.equal(pending[0].id, pendingBefore.id);
        assert.equal((await storedGame(page)).clues.length, 1);

        // Re-open the correction, change the category and replace the question.
        await page.getByTestId("pending-correct").click();
        await advance(page);
        await waitStep(page, "category");
        await chooseCategory(page, LIBRARIES);
        await page.getByTestId("matching-selection-name").waitFor();
        assert.equal(
            await page.getByTestId("matching-directions").innerText(),
            "Correct the awaiting question."
        );
        const correctedName = (await page.getByTestId("matching-selection-name").innerText()).trim();
        await confirmSelectionToPreview(page);
        await waitEnabled(page, "matching-replace-pending");
        await page.getByTestId("matching-replace-pending").click();
        await advance(page);
        await page.getByTestId("pending-replacement-notice").waitFor();
        assert.match(
            await page.getByTestId("pending-replacement-notice").innerText(),
            /Tell the Hider to use the new link/
        );
        pending = (await storedGame(page)).pendingQuestions;
        assert.equal(pending.length, 1);
        assert.notEqual(pending[0].id, pendingBefore.id);
        assert.equal(pending[0].question.kind, "matching");
        assert.equal(pending[0].question.label, correctedName);
        assert.equal(pending[0].question.matching?.category, LIBRARIES);
        assert.equal((await storedGame(page)).clues.length, 1);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
