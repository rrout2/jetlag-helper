import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";

import { buildAnswerMessage } from "../src/utils/shareMessages.ts";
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
import {
    advance,
    askRadarReady,
    askRadarShare,
    copyToOutcome,
    dismissReview,
    markSameDocument,
    assertSameDocument,
    openAnswerReview,
    questionFromMessage,
    recordReview,
    shareHandoff,
    shareToOutcome,
} from "./seekerRenderedHelpers.ts";
import { launchIsolatedDevices } from "./thermometerHost.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };
const STATE_KEY = "jetlag-helper-state";

type SavedGame = {
    clues: Array<Record<string, unknown>>;
    pendingQuestions: Array<Record<string, unknown>>;
    retiredQuestionRefs?: string[];
};

type WindowProbe = {
    __snapshotAtCopy?: string | null;
    __snapshotAtShare?: string | null;
    __tearHarness?: {
        snapshot(): {
            handoff: { calls: Array<{ outcome: string; data: { text: string | null } }> };
            clipboard: { calls: unknown[]; text: string | null };
        };
    };
};

async function installClipboardSnapshot(page: Page) {
    await page.evaluate(() => {
        const probe = window as unknown as WindowProbe;
        probe.__snapshotAtCopy = null;
        const clipboard = navigator.clipboard;
        const original = clipboard.writeText.bind(clipboard);
        clipboard.writeText = async (text: string) => {
            probe.__snapshotAtCopy = localStorage.getItem("jetlag-helper-state");
            return original(text);
        };
    });
}

async function installShareSnapshot(page: Page) {
    await page.evaluate(() => {
        const probe = window as unknown as WindowProbe;
        probe.__snapshotAtShare = null;
        const original = navigator.share;
        Object.defineProperty(navigator, "share", {
            configurable: true,
            writable: true,
            value: async (data: { text: string }) => {
                probe.__snapshotAtShare =
                    localStorage.getItem("jetlag-helper-state");
                return original.call(navigator, data);
            },
        });
    });
}

test("Seeker copy/share persists Awaiting answer before exposing a link and covers cancel, return, unavailable and clipboard fallbacks", { timeout: 60_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: CENTER },
        },
    });
    try {
        const page = devices.seeker.page;
        await askRadarReady(page);
        await installClipboardSnapshot(page);
        await copyToOutcome(page, "text-handoff-copy", "succeeded");
        await advance(page);
        assert.equal(
            await page.getByTestId("text-handoff-status").innerText(),
            "Copied"
        );
        const copiedFirst = (await readExchange(page)).clipboard.text;
        assert.ok(copiedFirst);
        const { link, linkObj } = questionFromMessage(copiedFirst);
        const reference = linkObj.reference;
        assert.match(link, /^http:\/\/jetlag\.localhost\/jetlag-helper\/#question=/);
        assert.equal((await readExchange(page)).handoff.calls.length, 0);
        const persistedAtCopy = await page.evaluate(
            () => (window as unknown as WindowProbe).__snapshotAtCopy
        );
        assert.ok(persistedAtCopy, "question was persisted before clipboard write");
        const pendingAtCopy = JSON.parse(persistedAtCopy) as SavedGame;
        assert.equal(pendingAtCopy.pendingQuestions.length, 1);
        assert.equal(pendingAtCopy.pendingQuestions[0].id, reference);
        await page.getByTestId("pending-panel").waitFor();

        // Failed clipboard reveals the selectable full message and does not
        // claim Copied; a later success clears the fallback.
        await setClipboardMode(page, "fail");
        await copyToOutcome(page, "text-handoff-copy", "failed");
        await advance(page);
        assert.equal(await page.getByTestId("text-handoff-status").innerText(), "");
        assert.equal(
            await page.getByTestId("text-handoff-fallback").getAttribute("data-reason"),
            "copy-failed"
        );
        assert.equal(
            await page.getByTestId("text-handoff-message").innerText(),
            copiedFirst
        );
        await setClipboardMode(page, "allow");
        await copyToOutcome(page, "text-handoff-copy", "succeeded");
        await advance(page);
        assert.equal(
            await page.getByTestId("text-handoff-status").innerText(),
            "Copied"
        );
        assert.equal(await page.getByTestId("text-handoff-fallback").count(), 0);

        // Returning from the platform handoff keeps controls available with
        // no success/failure claim and leaves the question awaiting.
        await setHandoffMode(page, "available");
        await installShareSnapshot(page);
        await shareToOutcome(page, "returned");
        await advance(page);
        assert.equal(await page.getByTestId("text-handoff-status").innerText(), "");
        assert.equal(await page.getByTestId("text-handoff-fallback").count(), 0);
        assert.equal(
            await page.getByTestId("text-handoff-share").isDisabled(),
            false
        );
        assert.equal(
            await page.getByTestId("text-handoff-copy").isDisabled(),
            false
        );
        const persistedAtShare = await page.evaluate(
            () => (window as unknown as WindowProbe).__snapshotAtShare
        );
        assert.ok(persistedAtShare, "question was persisted before share handoff");
        assert.equal(
            (JSON.parse(persistedAtShare) as SavedGame).pendingQuestions[0].id,
            reference
        );
        assert.equal(
            (await readExchange(page)).handoff.last?.data.text,
            copiedFirst
        );

        // Cancelling the handoff leaves the awaiting question open for later.
        await setHandoffMode(page, "cancel");
        await shareToOutcome(page, "cancelled");
        await advance(page);
        assert.equal(await page.getByTestId("text-handoff-fallback").count(), 0);
        assert.equal(await page.getByTestId("text-handoff-status").innerText(), "");
        assert.equal(
            await page.getByTestId("text-handoff-share").isDisabled(),
            false
        );
        const afterCancelMessage = (await readExchange(page)).handoff.last?.data.text;
        assert.equal(afterCancelMessage, copiedFirst);
        // Reloading confirms the cancelled handoff did not undo the awaiting save.
        await page.reload();
        await page.locator(".mapboxgl-canvas").waitFor();
        await advance(page);
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "1"
        );
        await page.getByTestId("pending-indicator").click();
        await advance(page);
        await page.getByTestId("pending-open").first().click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();

        // Unavailable messaging app shows the selectable full message with
        // Copy message still available; successful copy shows Copied.
        await setHandoffMode(page, "unavailable");
        await page.getByTestId("text-handoff-share").click();
        await page
            .locator('[data-testid="text-handoff-fallback"][data-reason="unavailable"]')
            .waitFor();
        assert.equal(
            await page.getByTestId("text-handoff-message").innerText(),
            copiedFirst
        );
        assert.equal(
            await page.getByTestId("text-handoff-copy").isDisabled(),
            false
        );
        assert.equal(await page.getByTestId("text-handoff-status").innerText(), "");
        assert.equal((await readExchange(page)).handoff.calls.length, 2);
        await copyToOutcome(page, "text-handoff-copy", "succeeded");
        await advance(page);
        assert.equal(
            await page.getByTestId("text-handoff-status").innerText(),
            "Copied"
        );
        assert.equal(await page.getByTestId("text-handoff-fallback").count(), 0);

        // A failed share surfaces the fallback without losing the awaiting save.
        await setHandoffMode(page, "fail");
        await shareToOutcome(page, "failed");
        await advance(page);
        assert.equal(
            await page.getByTestId("text-handoff-fallback").getAttribute("data-reason"),
            "unavailable"
        );
        assert.equal(
            await page.getByTestId("text-handoff-message").innerText(),
            copiedFirst
        );

        // Reload and reshare/copy the same frozen reference and payload.
        await page.reload();
        await page.locator(".mapboxgl-canvas").waitFor();
        await advance(page);
        await page.getByTestId("pending-indicator").click();
        await advance(page);
        await page.getByTestId("pending-open").first().click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        assert.match(
            await page.getByTestId("pending-panel-detail").innerText(),
            /37\.77490, -122\.41940/
        );
        await setHandoffMode(page, "available");
        await setClipboardMode(page, "allow");
        await installShareSnapshot(page);
        const reshared = await shareHandoff(page, "text-handoff-share");
        await advance(page);
        assert.equal(reshared, copiedFirst);
        const persistedAtReshare = await page.evaluate(
            () => (window as unknown as WindowProbe).__snapshotAtShare
        );
        assert.ok(persistedAtReshare);
        const pendingAtReshare = JSON.parse(persistedAtReshare) as SavedGame;
        assert.equal(pendingAtReshare.pendingQuestions[0].id, reference);
        await copyToOutcome(page, "text-handoff-copy", "succeeded");
        await advance(page);
        assert.equal((await readExchange(page)).clipboard.text, copiedFirst);
    } finally {
        await devices.close();
    }
});
test("Seeker pending queue keeps exact references across multiple questions, manual entry from a readable reply, Undo and history", { timeout: 60_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: CENTER },
        },
    });
    try {
        const page = devices.seeker.page;
        const first = await askRadarShare(page);
        await page.getByTestId("pending-panel-close").click();
        const second = await askRadarShare(page);
        assert.notEqual(first.reference, second.reference);
        assert.notEqual(first.link, second.link);

        await page.reload();
        await page.locator(".mapboxgl-canvas").waitFor();
        await advance(page);
        await page.getByTestId("nav-clues").click();
        await advance(page);
        assert.equal(await page.getByTestId("pending-row").count(), 2);
        assert.deepEqual(
            await page.getByTestId("pending-row").evaluateAll((rows) =>
                rows.map((row) => row.getAttribute("data-pending-id"))
            ),
            [first.reference, second.reference]
        );

        // Open the second looking question and enter the readable reply the
        // Hider sent in the text conversation, without opening any link.
        const parsedSecond = parseQuestionLink(second.link);
        assert.ok(parsedSecond.ok);
        if (!parsedSecond.ok) return;
        const readableReply = buildAnswerMessage(parsedSecond.link, "exclude");
        assert.match(readableReply, /Answer: No, outside/);
        assert.ok(findDeployedLinks(readableReply).length === 1);
        await page.getByTestId("pending-open").nth(1).click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        assert.match(
            await page.getByTestId("pending-panel-detail").innerText(),
            /37\.77490, -122\.41940/
        );
        await page.getByTestId("pending-enter-answer").click();
        await page.getByTestId("pending-answer-exclude").click();
        await advance(page);
        // Choosing an answer previews its real map effect without recording.
        await page.getByTestId("pending-panel-impact").waitFor();
        assert.equal(await page.getByTestId("answer-summary").count(), 0);
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "2",
            "previewing an answer leaves the awaiting question untouched"
        );
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*0/);
        assert.equal(
            await page.locator("[data-answer-preview]").first().getAttribute("data-answer-preview"),
            "exclude"
        );
        await page.getByTestId("pending-record-answer").click();
        await advance(page);
        await page.getByTestId("answer-summary").waitFor();
        assert.equal(
            await page.getByTestId("answer-summary").getAttribute("data-answer"),
            "exclude"
        );
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "1",
            "manual entry removes only the answered awaiting question"
        );
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*1/);

        await page.getByTestId("answer-summary-undo").click();
        await advance(page);
        assert.equal(await page.getByTestId("answer-summary").count(), 0);
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "2",
            "Undo restores the awaiting question"
        );
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*0/);

        // The answer link for the second question only records that exact
        // reference and leaves the first awaiting.
        const secondAnswerLink = deployedUrl(
            buildAnswerLink({ reference: second.reference, answer: "keep" })
        ).href;
        await markSameDocument(page);
        await openAnswerReview(page, secondAnswerLink);
        await assertSameDocument(page);
        await page.getByText("Question details", { exact: true }).click();
        assert.match(
            await page.getByTestId("answer-review-question").innerText(),
            /Center: 37\.77490, -122\.41940/
        );
        assert.match(
            await page.getByTestId("answer-review-answer").innerText(),
            /Yes, inside/
        );
        await recordReview(page);
        assert.equal(
            await page.getByTestId("answer-summary").getAttribute("data-answer"),
            "keep"
        );
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "1"
        );
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*1/);

        await page.reload();
        await page.locator(".mapboxgl-canvas").waitFor();
        await advance(page);
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*1/);
        // Reopening the recorded reply after reload explains it was already
        // recorded for this exact reference.
        await markSameDocument(page);
        await openAnswerReview(page, secondAnswerLink);
        await assertSameDocument(page);
        assert.equal(
            await page.getByTestId("answer-review-panel").getAttribute("data-review-status"),
            "already-recorded"
        );
        await dismissReview(page);
        const firstAnswerLink = deployedUrl(
            buildAnswerLink({ reference: first.reference, answer: "exclude" })
        ).href;
        await markSameDocument(page);
        await openAnswerReview(page, firstAnswerLink);
        await assertSameDocument(page);
        await recordReview(page);
        assert.equal(
            await page.getByTestId("answer-summary").getAttribute("data-answer"),
            "exclude"
        );
        assert.equal(await page.getByTestId("pending-indicator").count(), 0);
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*2/);
        await page.getByTestId("nav-clues").click();
        await advance(page);
        assert.equal(await page.getByTestId("clue-row").count(), 2);
        assert.equal(await page.getByTestId("pending-row").count(), 0);
        assert.deepEqual(
            await page.getByTestId("clue-answer-toggle").evaluateAll((buttons) =>
                buttons.map((button) => button.getAttribute("aria-label"))
            ),
            [
                "Answer: Outside. Reverse to Inside.",
                "Answer: Inside. Reverse to Outside.",
            ],
            "history shows the newest answer first"
        );
    } finally {
        await devices.close();
    }
});
