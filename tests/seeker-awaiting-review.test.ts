import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";

import {
    buildAnswerLink,
    parseQuestionLink,
} from "../src/utils/shareLinks.ts";
import {
    deployedUrl,
    findDeployedLinks,
    readExchange,
    setClipboardMode,
    setHandoffMode,
} from "./exchangeHarness.ts";
import { SAVE_DELAY_MS, launchIsolatedDevices } from "./thermometerHost.ts";
import {
    advanceRadarToPreview,
    askRadarReady,
    confirmMatchingSelection,
    waitEnabled,
} from "./seekerRenderedHelpers.ts";

const POINT = { latitude: 37.7749, longitude: -122.4194 };

async function advance(page: Page) {
    await page.clock.fastForward(SAVE_DELAY_MS);
}

async function storedGame(page: Page) {
    return page.evaluate(() => {
        const raw = localStorage.getItem("jetlag-helper-state");
        return raw ? JSON.parse(raw) : null;
    });
}

test("first share persists before handoff, keeps fallback across the move to awaiting, and replacement retires the old link", { timeout: 45_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "unavailable",
            clipboard: "fail",
            geolocation: { mode: "fixed", point: POINT },
        },
    });
    try {
        const page = devices.seeker.page;
        await askRadarReady(page);
        await page.getByTestId("text-handoff-share").click();
        await advance(page);

        await page.getByTestId("pending-panel").waitFor();
        assert.equal(
            await page.getByTestId("text-handoff-fallback").getAttribute("data-reason"),
            "unavailable"
        );
        const message = await page.getByTestId("text-handoff-message").textContent();
        assert.ok(message?.includes("Jet Lag Helper question"));
        const [link] = findDeployedLinks(message ?? "");
        assert.ok(link);
        const parsed = parseQuestionLink(link);
        assert.equal(parsed.ok, true);
        if (!parsed.ok) return;
        const firstRef = parsed.link.reference;
        assert.equal(await page.getByTestId("text-handoff-share").textContent(), "Share again");

        const saved = await storedGame(page);
        assert.equal(saved.pendingQuestions.length, 1);
        assert.equal(saved.pendingQuestions[0].id, firstRef);
        assert.deepEqual(saved.pendingQuestions[0].finalized, {
            reference: firstRef,
            question: parsed.link.question,
        });
        assert.equal((await readExchange(page)).handoff.calls.length, 0);

        await page.getByTestId("text-handoff-copy").click();
        await advance(page);
        assert.equal(
            await page.getByTestId("text-handoff-fallback").getAttribute("data-reason"),
            "copy-failed"
        );
        assert.ok(
            (await page.getByTestId("text-handoff-message").textContent())?.includes(link)
        );

        // Reload and share again reuses the frozen reference and link.
        await page.reload();
        await page.locator(".mapboxgl-canvas").waitFor();
        await advance(page);
        await page.getByTestId("pending-indicator").click();
        await page.getByTestId("pending-open").first().click();
        await advance(page);
        await setHandoffMode(page, "available");
        await page.getByTestId("text-handoff-share").click();
        await advance(page);
        const secondMessage = (await readExchange(page)).handoff.last?.data.text ?? "";
        assert.deepEqual(findDeployedLinks(secondMessage), [link]);

        // Correcting leaves the original awaiting until an explicit replace.
        await page.getByTestId("pending-correct").click();
        await advance(page);
        await page.getByTestId("radar-radius").fill("2.5");
        await advance(page);
        assert.equal((await storedGame(page)).pendingQuestions[0].id, firstRef);
        await advanceRadarToPreview(page);
        assert.equal(
            await page.getByRole("button", { name: "Replace question", exact: true }).count(),
            1,
            "the decorative eyebrow does not duplicate the accessible name"
        );
        await page.getByTestId("radar-replace-pending").click();
        await advance(page);
        await page.getByTestId("pending-replacement-notice").waitFor();
        const replaced = await storedGame(page);
        assert.equal(replaced.pendingQuestions.length, 1);
        const newRef = replaced.pendingQuestions[0].id;
        assert.notEqual(newRef, firstRef);
        assert.deepEqual(replaced.retiredQuestionRefs, [firstRef]);

        const oldAnswer = buildAnswerLink({ reference: firstRef, answer: "keep" });
        await page.evaluate((hash) => {
            location.hash = hash;
        }, oldAnswer.slice(oldAnswer.indexOf("#")));
        await advance(page);
        await page.getByTestId("answer-review-panel").waitFor();
        assert.equal(
            await page.getByTestId("answer-review-panel").getAttribute("data-review-status"),
            "retired"
        );
        assert.equal((await storedGame(page)).clues.length, 0);
    } finally {
        await devices.close();
    }
});

test("storage failure surfaces before exposing any link and leaves the question unsaved", { timeout: 30_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: POINT },
        },
    });
    try {
        const page = devices.seeker.page;
        await askRadarReady(page);
        await page.evaluate(() => {
            const scope = window as unknown as { __setItem: unknown };
            scope.__setItem = Storage.prototype.setItem;
            Storage.prototype.setItem = () => {
                throw new DOMException("QuotaExceededError");
            };
        });
        await page.getByTestId("text-handoff-share").click();
        await advance(page);
        await page.getByTestId("text-handoff-error").waitFor();
        assert.equal(await page.getByTestId("text-handoff-message").count(), 0);
        assert.equal((await readExchange(page)).handoff.calls.length, 0);
        assert.equal((await storedGame(page))?.pendingQuestions?.length ?? 0, 0);

        await page.evaluate(() => {
            const scope = window as unknown as { __setItem: unknown };
            Storage.prototype.setItem = scope.__setItem as typeof Storage.prototype.setItem;
        });
        await setClipboardMode(page, "allow");
        await page.getByTestId("text-handoff-copy").click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        assert.equal(await page.getByTestId("text-handoff-status").textContent(), "Copied");
        assert.equal((await readExchange(page)).clipboard.last?.outcome, "succeeded");
    } finally {
        await devices.close();
    }
});

test("answer links review and record only the active awaiting question, with Undo and duplicate protection", { timeout: 45_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: POINT },
        },
    });
    try {
        const page = devices.seeker.page;
        await askRadarReady(page);
        await page.getByTestId("text-handoff-share").click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        const message = (await readExchange(page)).handoff.last?.data.text ?? "";
        const [questionLink] = findDeployedLinks(message);
        const question = parseQuestionLink(questionLink ?? "");
        assert.equal(question.ok, true);
        if (!question.ok) return;
        const reference = question.link.reference;
        const answerLink = buildAnswerLink({ reference, answer: "keep" });

        await page.goto(deployedUrl(answerLink).href);
        await page.locator(".mapboxgl-canvas").waitFor();
        await advance(page);
        await page.getByTestId("answer-review-panel").waitFor();
        assert.equal(
            await page.getByTestId("answer-review-panel").getAttribute("data-review-status"),
            "ready"
        );
        assert.ok(
            (await page.getByTestId("answer-review-question").textContent())?.includes(
                "Center: 37.77490, -122.41940"
            )
        );
        assert.equal((await storedGame(page)).clues.length, 0);

        await page.getByTestId("answer-review-dismiss").click();
        await advance(page);
        assert.equal((await storedGame(page)).pendingQuestions.length, 1);
        assert.equal((await storedGame(page)).clues.length, 0);
        assert.equal(new URL(page.url()).hash, "");

        await page.reload();
        await page.locator(".mapboxgl-canvas").waitFor();
        await advance(page);
        await page.goto(deployedUrl(answerLink).href);
        await advance(page);
        await page.getByTestId("answer-review-panel").waitFor();
        await page.getByTestId("answer-review-record").click();
        await advance(page);
        await page.getByTestId("answer-summary").waitFor();
        const recorded = await storedGame(page);
        assert.equal(recorded.pendingQuestions.length, 0);
        assert.equal(recorded.clues.length, 1);
        assert.equal(recorded.clues[0].reference, reference);

        await page.getByTestId("answer-summary-undo").click();
        await advance(page);
        const undone = await storedGame(page);
        assert.equal(undone.clues.length, 0);
        assert.equal(undone.pendingQuestions[0].id, reference);

        await page.reload();
        await page.locator(".mapboxgl-canvas").waitFor();
        await advance(page);
        await page.goto(deployedUrl(answerLink).href);
        await advance(page);
        await page.getByTestId("answer-review-panel").waitFor();
        await page.getByTestId("answer-review-record").click();
        await advance(page);
        await page.reload();
        await page.locator(".mapboxgl-canvas").waitFor();
        await advance(page);
        await page.goto(deployedUrl(answerLink).href);
        await advance(page);
        await page.getByTestId("answer-review-panel").waitFor();
        assert.equal(
            await page.getByTestId("answer-review-panel").getAttribute("data-review-status"),
            "already-recorded"
        );
        assert.equal(await page.getByTestId("answer-review-record").count(), 0);
        assert.equal((await storedGame(page)).clues.length, 1);

        // The same link in another active game explains it belongs elsewhere.
        await page.getByTestId("answer-review-dismiss").click();
        await advance(page);
        await page.getByRole("button", { name: "Map settings" }).click();
        await page.getByTestId("settings-new-game").click();
        await advance(page);
        await page.reload();
        await page.locator(".mapboxgl-canvas").waitFor();
        await advance(page);
        await page.goto(deployedUrl(answerLink).href);
        await advance(page);
        await page.getByTestId("answer-review-panel").waitFor();
        assert.equal(
            await page.getByTestId("answer-review-panel").getAttribute("data-review-status"),
            "unknown"
        );
        const errorText = await page.getByTestId("answer-review-error").innerText();
        assert.match(errorText, /active game/);
        assert.match(errorText, /different game/);
        assert.equal((await storedGame(page)).clues.length, 0);
    } finally {
        await devices.close();
    }
});

test("Matching share freezes the exact selection and captured map revision", { timeout: 30_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: POINT },
        },
    });
    try {
        const page = devices.seeker.page;
        await page.getByTestId("nav-ask").click();
        await advance(page);
        await page.getByTestId("ask-matching").click();
        await advance(page);
        await page
            .locator('[data-testid="matching-category"][data-category="6"]')
            .click();
        await advance(page);
        await page.getByTestId("matching-selection-name").waitFor();
        const selectionName = (await page.getByTestId("matching-selection-name").textContent())?.trim();
        const selectionKey = await page
            .getByTestId("matching-panel")
            .getAttribute("data-selection");
        await confirmMatchingSelection(page);
        await waitEnabled(page, "text-handoff-share");
        await page.getByTestId("text-handoff-share").click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        const saved = await storedGame(page);
        const pending = saved.pendingQuestions[0];
        assert.equal(pending.finalized.question.kind, "matching");
        assert.equal(pending.finalized.question.selection.id, selectionKey);
        assert.equal(pending.finalized.question.selection.name, selectionName);
        assert.equal(
            typeof pending.finalized.question.revision === "string" &&
                pending.finalized.question.revision.startsWith("m1-"),
            true
        );
        assert.equal(
            pending.finalized.question.revision,
            pending.question.matching.revision
        );
    } finally {
        await devices.close();
    }
});

test("an answer arriving during correction keeps the recorded clue and opens its existing edit flow", { timeout: 45_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: POINT },
        },
    });
    try {
        const page = devices.seeker.page;
        await askRadarReady(page);
        await page.getByTestId("text-handoff-share").click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        const message = (await readExchange(page)).handoff.last?.data.text ?? "";
        const [questionLink] = findDeployedLinks(message);
        const question = parseQuestionLink(questionLink ?? "");
        assert.equal(question.ok, true);
        if (!question.ok) return;
        const reference = question.link.reference;

        await page.getByTestId("pending-correct").click();
        await advance(page);
        await page.getByTestId("radar-radius").fill("2");
        await advance(page);
        const answerLink = buildAnswerLink({ reference, answer: "keep" });
        await page.evaluate((hash) => {
            location.hash = hash;
        }, answerLink.slice(answerLink.indexOf("#")));
        await advance(page);
        await page.getByTestId("answer-review-record").click();
        await advance(page);
        await page.getByTestId("answer-summary").waitFor();

        // Still in correction with the corrected radius; replacing rechecks the
        // active awaiting reference, keeps the clue and opens the existing edit.
        await advanceRadarToPreview(page);
        await page.getByTestId("radar-replace-pending").click();
        await advance(page);
        const saved = await storedGame(page);
        assert.equal(saved.clues.length, 1);
        assert.equal(saved.clues[0].reference, reference);
        assert.equal(saved.pendingQuestions.length, 0);
        assert.ok(
            (await page.getByTestId("panel-notice").textContent())?.includes(
                "already answered"
            )
        );
        assert.equal(await page.getByTestId("clue-panel-body").getAttribute("data-panel-view"), "radar");
    } finally {
        await devices.close();
    }
});
