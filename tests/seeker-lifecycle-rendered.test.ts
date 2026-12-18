import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";

import { buildAnswerMessage } from "../src/utils/shareMessages.ts";
import {
    buildAnswerLink,
    parseQuestionLink,
} from "../src/utils/shareLinks.ts";
import {
    MAP_URL,
    deployedUrl,
    findDeployedLinks,
    readExchange,
    setClipboardMode,
    setHandoffMode,
} from "./exchangeHarness.ts";
import { SAVE_DELAY_MS, launchIsolatedDevices } from "./thermometerHost.ts";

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
    __sameDocument?: string;
    __tearHarness?: {
        snapshot(): {
            handoff: { calls: Array<{ outcome: string; data: { text: string | null } }> };
            clipboard: { calls: unknown[]; text: string | null };
        };
    };
};

async function advance(page: Page) {
    await page.clock.fastForward(SAVE_DELAY_MS);
}

async function storedGame(page: Page): Promise<SavedGame> {
    const raw = await page.evaluate((key) => localStorage.getItem(key), STATE_KEY);
    assert.ok(raw, "expected a saved Seeker game");
    return JSON.parse(raw) as SavedGame;
}

async function waitEnabled(page: Page, testId: string) {
    await page.waitForFunction((id) => {
        const button = document.querySelector(
            `[data-testid="${id}"]`
        ) as HTMLButtonElement | null;
        return Boolean(button && !button.disabled);
    }, testId);
}

async function askRadarReady(page: Page) {
    await page.getByTestId("nav-ask").click();
    await advance(page);
    await page.getByTestId("ask-panel").waitFor();
    await page.getByTestId("ask-radar").click();
    await advance(page);
    await page.waitForFunction(() =>
        document.querySelector('[data-testid="radar-center-status"]')?.textContent?.includes(
            "lat, lng"
        )
    );
    await waitEnabled(page, "text-handoff-share");
    await waitEnabled(page, "text-handoff-copy");
}

async function shareHandoff(page: Page, testId: string): Promise<string> {
    const before = (await readExchange(page)).handoff.calls.length;
    await page.getByTestId(testId).click();
    await page.waitForFunction((previous) => {
        const harness = (window as unknown as WindowProbe).__tearHarness;
        if (!harness) return false;
        return harness.snapshot().handoff.calls.length > previous;
    }, before);
    const snapshot = await readExchange(page);
    const message = snapshot.handoff.last?.data.text;
    assert.ok(message, "expected a prepared handoff message");
    return message;
}

async function shareToOutcome(
    page: Page,
    outcome: "returned" | "cancelled" | "failed"
) {
    const before = (await readExchange(page)).handoff.calls.length;
    await page.getByTestId("text-handoff-share").click();
    await page.waitForFunction(
        ({ previous, expected }) => {
            const harness = (window as unknown as WindowProbe).__tearHarness;
            if (!harness) return false;
            const snapshot = harness.snapshot();
            return (
                snapshot.handoff.calls.length > previous &&
                snapshot.handoff.calls[snapshot.handoff.calls.length - 1].outcome ===
                    expected
            );
        },
        { previous: before, expected: outcome }
    );
}

async function copyToOutcome(page: Page, testId: string, outcome: "succeeded" | "failed") {
    const before = (await readExchange(page)).clipboard.calls.length;
    await page.getByTestId(testId).click();
    await page.waitForFunction(
        ({ previous, expected }) => {
            const harness = (window as unknown as WindowProbe).__tearHarness;
            if (!harness) return false;
            const snapshot = harness.snapshot();
            return (
                snapshot.clipboard.calls.length > previous &&
                snapshot.clipboard.calls[snapshot.clipboard.calls.length - 1].outcome ===
                    expected
            );
        },
        { previous: before, expected: outcome }
    );
    const snapshot = await readExchange(page);
    return snapshot.clipboard.lastText;
}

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

function questionFromMessage(message: string) {
    const [link] = findDeployedLinks(message);
    assert.ok(link, "expected a question link in the message");
    const parsed = parseQuestionLink(link);
    assert.ok(parsed.ok);
    if (!parsed.ok) throw new Error("Invalid generated question link");
    return { link, linkObj: parsed.link };
}

async function askRadarShare(page: Page): Promise<{
    message: string;
    link: string;
    reference: string;
}> {
    await askRadarReady(page);
    const message = await shareHandoff(page, "text-handoff-share");
    await advance(page);
    await page.getByTestId("pending-panel").waitFor();
    const { link, linkObj } = questionFromMessage(message);
    return { message, link, reference: linkObj.reference };
}

async function markSameDocument(page: Page) {
    await page.evaluate(() => {
        (window as unknown as WindowProbe).__sameDocument = "kept";
    });
}

async function assertSameDocument(page: Page) {
    assert.equal(
        await page.evaluate(
            () => (window as unknown as WindowProbe).__sameDocument
        ),
        "kept",
        "route change happened without a document reload"
    );
}

async function setLocationHref(page: Page, href: string) {
    await page.evaluate((next) => {
        window.location.href = next;
    }, href);
}

async function openAnswerReview(page: Page, answerLink: string) {
    await setLocationHref(page, answerLink);
    await page.getByTestId("answer-review-panel").waitFor();
    await advance(page);
}

async function dismissReview(page: Page) {
    await page.getByTestId("answer-review-dismiss").click();
    await page.getByTestId("answer-review-panel").waitFor({ state: "detached" });
}

async function recordReview(page: Page) {
    const record = page.getByRole("button", { name: "Record answer", exact: true });
    assert.equal(await record.count(), 1);
    await record.click();
    await advance(page);
    await page.getByTestId("answer-summary").waitFor();
}

function payloadHash(payload: unknown): string {
    return `#answer=${Buffer.from(JSON.stringify(payload)).toString("base64url")}`;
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
        const saved = await storedGame(page);
        assert.equal(saved.pendingQuestions.length, 1);
        assert.equal(saved.pendingQuestions[0].id, reference);
        assert.equal(saved.clues.length, 0);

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
        const afterCancel = await storedGame(page);
        assert.equal(afterCancel.pendingQuestions.length, 1);
        assert.equal(afterCancel.pendingQuestions[0].id, reference);
        const afterCancelMessage = (await readExchange(page)).handoff.last?.data.text;
        assert.equal(afterCancelMessage, copiedFirst);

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
        assert.equal((await storedGame(page)).pendingQuestions.length, 1);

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
        assert.deepEqual(
            pendingAtReshare.pendingQuestions[0].finalized,
            pendingAtCopy.pendingQuestions[0].finalized
        );
        await copyToOutcome(page, "text-handoff-copy", "succeeded");
        await advance(page);
        assert.equal((await readExchange(page)).clipboard.text, copiedFirst);
        const finalSaved = await storedGame(page);
        assert.equal(finalSaved.pendingQuestions.length, 1);
        assert.equal(finalSaved.pendingQuestions[0].id, reference);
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
        const second = await askRadarShare(page);
        assert.notEqual(first.reference, second.reference);
        assert.notEqual(first.link, second.link);
        const savedTwo = await storedGame(page);
        assert.equal(savedTwo.pendingQuestions.length, 2);
        assert.deepEqual(
            savedTwo.pendingQuestions.map(({ id }) => id),
            [first.reference, second.reference]
        );
        assert.deepEqual(
            (
                savedTwo.pendingQuestions[0] as {
                    finalized: { question: unknown };
                }
            ).finalized.question,
            (
                savedTwo.pendingQuestions[1] as {
                    finalized: { question: unknown };
                }
            ).finalized.question,
            "identical questions still get distinct references"
        );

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
        await page.getByTestId("pending-answer-exclude").click();
        await advance(page);
        await page.getByTestId("answer-summary").waitFor();
        const manual = await storedGame(page);
        assert.equal(manual.clues.length, 1);
        assert.equal(manual.clues[0].reference, second.reference);
        assert.equal(manual.clues[0].answer, "exclude");
        assert.deepEqual(
            manual.pendingQuestions.map(({ id }) => id),
            [first.reference]
        );
        assert.equal(
            await page.getByTestId("answer-summary").getAttribute("data-answer"),
            "exclude"
        );

        await page.getByTestId("answer-summary-undo").click();
        await advance(page);
        assert.equal(await page.getByTestId("answer-summary").count(), 0);
        const undone = await storedGame(page);
        assert.equal(undone.clues.length, 0);
        assert.deepEqual(
            undone.pendingQuestions.map(({ id }) => id),
            [first.reference, second.reference]
        );

        // The answer link for the second question only records that exact
        // reference and leaves the first awaiting.
        const secondAnswerLink = deployedUrl(
            buildAnswerLink({ reference: second.reference, answer: "keep" })
        ).href;
        await markSameDocument(page);
        await openAnswerReview(page, secondAnswerLink);
        await assertSameDocument(page);
        assert.match(
            await page.getByTestId("answer-review-question").innerText(),
            /Center: 37\.77490, -122\.41940/
        );
        assert.match(
            await page.getByTestId("answer-review-answer").innerText(),
            /Yes, inside/
        );
        await recordReview(page);
        const answeredSecond = await storedGame(page);
        assert.equal(answeredSecond.clues.length, 1);
        assert.equal(answeredSecond.clues[0].reference, second.reference);
        assert.equal(answeredSecond.clues[0].answer, "keep");
        assert.deepEqual(
            answeredSecond.pendingQuestions.map(({ id }) => id),
            [first.reference]
        );

        await page.reload();
        await page.locator(".mapboxgl-canvas").waitFor();
        await advance(page);
        assert.equal((await storedGame(page)).clues[0].reference, second.reference);
        const firstAnswerLink = deployedUrl(
            buildAnswerLink({ reference: first.reference, answer: "exclude" })
        ).href;
        await markSameDocument(page);
        await openAnswerReview(page, firstAnswerLink);
        await assertSameDocument(page);
        await recordReview(page);
        const both = await storedGame(page);
        assert.equal(both.pendingQuestions.length, 0);
        assert.deepEqual(
            both.clues.map(({ reference }) => reference),
            [second.reference, first.reference],
            "answers stay in answer order"
        );
        await page.getByTestId("nav-clues").click();
        await advance(page);
        assert.equal(await page.getByTestId("clue-row").count(), 2);
        assert.equal(await page.getByTestId("pending-row").count(), 0);
    } finally {
        await devices.close();
    }
});

test("answer review clears its own route fragment on dismiss and record, reopens the same reply without reload, and preserves Undo and after-record explanation", { timeout: 60_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: CENTER },
        },
    });
    try {
        const page = devices.seeker.page;
        const question = await askRadarShare(page);
        const baseAnswerLink = deployedUrl(
            buildAnswerLink({ reference: question.reference, answer: "keep" })
        );
        const probedAnswerLink = new URL(baseAnswerLink);
        probedAnswerLink.search = "?probe=1";
        await page.evaluate(() => {
            history.replaceState(history.state, "", "/jetlag-helper/?probe=1");
        });
        assert.equal(new URL(page.url()).search, "?probe=1");

        await markSameDocument(page);
        await openAnswerReview(page, probedAnswerLink.href);
        await assertSameDocument(page);
        assert.equal(
            await page
                .getByRole("button", { name: "Record answer", exact: true })
                .count(),
            1
        );
        await dismissReview(page);
        assert.equal(new URL(page.url()).pathname, "/jetlag-helper/");
        assert.equal(new URL(page.url()).search, "?probe=1");
        assert.equal(new URL(page.url()).hash, "");
        await assertSameDocument(page);
        assert.equal((await storedGame(page)).pendingQuestions.length, 1);
        assert.equal((await storedGame(page)).clues.length, 0);

        // Reopening the exact generated reply in the same document triggers
        // review again, without a manual reload.
        await markSameDocument(page);
        await openAnswerReview(page, probedAnswerLink.href);
        await assertSameDocument(page);
        await recordReview(page);
        assert.equal(new URL(page.url()).search, "?probe=1");
        assert.equal(new URL(page.url()).hash, "");
        await assertSameDocument(page);
        assert.equal((await storedGame(page)).clues.length, 1);
        assert.equal((await storedGame(page)).pendingQuestions.length, 0);

        // Reopening after recording explains the duplicate and keeps one clue.
        await markSameDocument(page);
        await openAnswerReview(page, probedAnswerLink.href);
        await assertSameDocument(page);
        assert.equal(
            await page
                .getByTestId("answer-review-panel")
                .getAttribute("data-review-status"),
            "already-recorded"
        );
        assert.match(
            await page.getByTestId("answer-review-error").innerText(),
            /already recorded[\s\S]*cannot add or overwrite/
        );
        assert.equal(await page.getByTestId("answer-review-record").count(), 0);
        assert.equal(await page.getByTestId("answer-review-edit-clue").count(), 1);
        assert.equal((await storedGame(page)).clues.length, 1);

        // Post-recording correction opens the existing clue editor and clears
        // the consumed route fragment.
        await page.getByTestId("answer-review-edit-clue").click();
        await advance(page);
        await page
            .locator('[data-testid="clue-panel-body"][data-panel-view="radar"]')
            .waitFor();
        await page.getByTestId("radar-cancel").waitFor();
        assert.equal(new URL(page.url()).hash, "");
        await assertSameDocument(page);
        assert.equal((await storedGame(page)).clues.length, 1);
        await page.getByTestId("radar-cancel").click();
        await advance(page);
        await page
            .locator('[data-testid="clue-panel-body"][data-panel-view="clues"]')
            .waitFor();
        await page.getByTestId("clue-panel-close").click();
        await advance(page);

        // Undo still restores the awaiting question and its link works again.
        await page.getByTestId("answer-summary-undo").click();
        await advance(page);
        const undone = await storedGame(page);
        assert.equal(undone.clues.length, 0);
        assert.equal(undone.pendingQuestions.length, 1);
        assert.equal(undone.pendingQuestions[0].id, question.reference);
        await markSameDocument(page);
        await openAnswerReview(page, probedAnswerLink.href);
        await assertSameDocument(page);
        assert.equal(
            await page.getByTestId("answer-review-panel").getAttribute("data-review-status"),
            "ready"
        );

        // Closing the review panel also clears its own fragment.
        await page.getByTestId("clue-panel-close").click();
        await page.getByTestId("answer-review-panel").waitFor({ state: "detached" });
        assert.equal(new URL(page.url()).search, "?probe=1");
        assert.equal(new URL(page.url()).hash, "");
        await assertSameDocument(page);
        await markSameDocument(page);
        await openAnswerReview(page, probedAnswerLink.href);
        await assertSameDocument(page);
        await dismissReview(page);
        assert.equal(new URL(page.url()).hash, "");
    } finally {
        await devices.close();
    }
});

test("dismissing answer review during correction keeps the draft open and leaves unrelated hashes alone", { timeout: 60_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: CENTER },
        },
    });
    try {
        const page = devices.seeker.page;
        const question = await askRadarShare(page);
        await page.getByTestId("pending-correct").click();
        await advance(page);
        await page.getByTestId("radar-radius").fill("2.5");
        await advance(page);
        assert.equal(
            await page.getByTestId("radar-replace-pending").isEnabled(),
            true
        );
        const answerLink = deployedUrl(
            buildAnswerLink({ reference: question.reference, answer: "keep" })
        ).href;

        await markSameDocument(page);
        await openAnswerReview(page, answerLink);
        await assertSameDocument(page);
        assert.equal(
            await page.getByTestId("answer-review-panel").getAttribute("data-review-status"),
            "ready"
        );
        await dismissReview(page);
        assert.equal(new URL(page.url()).hash, "");
        await assertSameDocument(page);
        await page
            .locator('[data-testid="clue-panel-body"][data-panel-view="radar"]')
            .waitFor();
        assert.equal(await page.getByTestId("radar-replace-pending").isVisible(), true);
        assert.equal(await page.getByTestId("radar-radius").inputValue(), "2.5");
        const pending = await storedGame(page);
        assert.equal(pending.pendingQuestions.length, 1);
        assert.equal(pending.pendingQuestions[0].id, question.reference);
        assert.equal(
            (
                pending.pendingQuestions[0] as {
                    finalized: { question: { radiusMiles: number } };
                }
            ).finalized.question.radiusMiles,
            1,
            "correction draft does not change the awaiting payload before replace"
        );

        // An unrelated hash belongs to another flow and must not be cleared.
        await markSameDocument(page);
        await openAnswerReview(page, answerLink);
        await page.evaluate(() => {
            history.replaceState(
                history.state,
                "",
                "/jetlag-helper/?probe=1#other=keep"
            );
        });
        await dismissReview(page);
        assert.equal(new URL(page.url()).pathname, "/jetlag-helper/");
        assert.equal(new URL(page.url()).search, "?probe=1");
        assert.equal(new URL(page.url()).hash, "#other=keep");
        await assertSameDocument(page);
        assert.equal(await page.getByTestId("radar-radius").inputValue(), "2.5");
        assert.equal((await storedGame(page)).clues.length, 0);
    } finally {
        await devices.close();
    }
});

test("correction before and after replacement mints new references, retires old links, and resharing after reload reuses the frozen payload", { timeout: 75_000 }, async () => {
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

        await page.getByTestId("pending-correct").click();
        await advance(page);
        await page.getByTestId("radar-radius").fill("2.5");
        await advance(page);
        await page.getByTestId("radar-replace-pending").click();
        await advance(page);
        await page.getByTestId("pending-replacement-notice").waitFor();
        assert.match(
            await page.getByTestId("pending-replacement-notice").innerText(),
            /Tell the Hider to use the new link/
        );
        const firstReplacement = await storedGame(page);
        assert.equal(firstReplacement.pendingQuestions.length, 1);
        const secondRef = firstReplacement.pendingQuestions[0].id as string;
        assert.notEqual(secondRef, first.reference);
        assert.deepEqual(firstReplacement.retiredQuestionRefs, [first.reference]);
        assert.equal(
            (
                firstReplacement.pendingQuestions[0] as {
                    finalized: { question: { radiusMiles: number } };
                }
            ).finalized.question.radiusMiles,
            2.5
        );

        const secondMessage = await shareHandoff(page, "text-handoff-share");
        await advance(page);
        const { link: secondLink, linkObj: secondParsed } =
            questionFromMessage(secondMessage);
        assert.equal(secondParsed.reference, secondRef);
        assert.equal(
            secondParsed.question.kind === "radar" &&
                secondParsed.question.radiusMiles,
            2.5
        );
        assert.match(secondLink, /^http:\/\/jetlag\.localhost\/jetlag-helper\/#question=/);

        const oldAfterFirst = deployedUrl(
            buildAnswerLink({ reference: first.reference, answer: "keep" })
        ).href;
        await markSameDocument(page);
        await openAnswerReview(page, oldAfterFirst);
        await assertSameDocument(page);
        assert.equal(
            await page.getByTestId("answer-review-panel").getAttribute("data-review-status"),
            "retired"
        );
        assert.match(
            await page.getByTestId("answer-review-error").innerText(),
            /replaced by a newer question/
        );
        assert.equal((await storedGame(page)).clues.length, 0);
        await dismissReview(page);
        assert.equal(new URL(page.url()).hash, "");

        // Correcting the replacement again retires the middle reference too.
        await page.getByTestId("pending-indicator").click();
        await advance(page);
        await page.getByTestId("pending-open").first().click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        await page.getByTestId("pending-correct").click();
        await advance(page);
        await page.getByTestId("radar-radius").fill("3");
        await advance(page);
        await page.getByTestId("radar-replace-pending").click();
        await advance(page);
        await page.getByTestId("pending-replacement-notice").waitFor();
        const secondReplacement = await storedGame(page);
        assert.equal(secondReplacement.pendingQuestions.length, 1);
        const thirdRef = secondReplacement.pendingQuestions[0].id as string;
        assert.notEqual(thirdRef, secondRef);
        assert.equal(secondReplacement.retiredQuestionRefs?.includes(first.reference), true);
        assert.equal(secondReplacement.retiredQuestionRefs?.includes(secondRef), true);
        assert.equal(
            (
                secondReplacement.pendingQuestions[0] as {
                    finalized: { question: { radiusMiles: number } };
                }
            ).finalized.question.radiusMiles,
            3
        );

        const thirdMessage = await shareHandoff(page, "text-handoff-share");
        await advance(page);
        const { link: thirdLink } = questionFromMessage(thirdMessage);
        assert.match(thirdLink, /^http:\/\/jetlag\.localhost\/jetlag-helper\/#question=/);

        const middleAfterSecond = deployedUrl(
            buildAnswerLink({ reference: secondRef, answer: "keep" })
        ).href;
        await markSameDocument(page);
        await openAnswerReview(page, middleAfterSecond);
        await assertSameDocument(page);
        assert.equal(
            await page.getByTestId("answer-review-panel").getAttribute("data-review-status"),
            "retired"
        );
        await dismissReview(page);

        // Reload and Share again reuses the exact third frozen message/link.
        await page.reload();
        await page.locator(".mapboxgl-canvas").waitFor();
        await advance(page);
        await page.getByTestId("pending-indicator").click();
        await advance(page);
        await page.getByTestId("pending-open").first().click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        const reshared = await shareHandoff(page, "text-handoff-share");
        await advance(page);
        assert.equal(reshared, thirdMessage);
        assert.equal((await storedGame(page)).pendingQuestions[0].id, thirdRef);

        const thirdAnswer = deployedUrl(
            buildAnswerLink({ reference: thirdRef, answer: "keep" })
        ).href;
        await markSameDocument(page);
        await openAnswerReview(page, thirdAnswer);
        await assertSameDocument(page);
        assert.match(
            await page.getByTestId("answer-review-question").innerText(),
            /Radius: 3 miles/
        );
        await recordReview(page);
        const recorded = await storedGame(page);
        assert.equal(recorded.clues.length, 1);
        assert.equal(recorded.clues[0].reference, thirdRef);
        assert.equal(recorded.clues[0].radiusMiles, 3);
        assert.equal(recorded.pendingQuestions.length, 0);
    } finally {
        await devices.close();
    }
});

test("archive interactions treat old-game answer links as unmatched until restore makes the awaiting question recordable", { timeout: 60_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: CENTER },
        },
    });
    try {
        const page = devices.seeker.page;
        const question = await askRadarShare(page);
        const answerLink = deployedUrl(
            buildAnswerLink({ reference: question.reference, answer: "keep" })
        ).href;

        await page.getByRole("button", { name: "Map settings" }).click();
        await page.getByTestId("settings-panel").waitFor();
        await page.getByTestId("settings-new-game").click();
        await advance(page);
        await page.getByTestId("settings-panel").waitFor({ state: "detached" });
        const fresh = await storedGame(page);
        assert.equal(fresh.clues.length, 0);
        assert.equal(fresh.pendingQuestions.length, 0);

        await markSameDocument(page);
        await openAnswerReview(page, answerLink);
        await assertSameDocument(page);
        assert.equal(
            await page.getByTestId("answer-review-panel").getAttribute("data-review-status"),
            "unknown"
        );
        const errorText = await page.getByTestId("answer-review-error").innerText();
        assert.match(errorText, /active game/);
        assert.match(errorText, /different game/);
        assert.equal((await storedGame(page)).clues.length, 0);
        assert.equal((await storedGame(page)).pendingQuestions.length, 0);
        await dismissReview(page);
        assert.equal(new URL(page.url()).hash, "");

        // Viewing the archived game never makes its pending question active.
        await page.getByRole("button", { name: "Map settings" }).click();
        await page.getByTestId("settings-panel").waitFor();
        assert.equal(await page.getByTestId("archive-row").count(), 1);
        await page.getByTestId("archive-view").click();
        await page.getByTestId("archive-details").waitFor();
        assert.equal((await storedGame(page)).pendingQuestions.length, 0);
        assert.equal((await storedGame(page)).clues.length, 0);
        await page.getByTestId("archive-restore").click();
        await advance(page);
        await page.getByTestId("settings-panel").waitFor({ state: "detached" });
        const restored = await storedGame(page);
        assert.equal(restored.clues.length, 0);
        assert.equal(restored.pendingQuestions.length, 1);
        assert.equal(restored.pendingQuestions[0].id, question.reference);

        await markSameDocument(page);
        await openAnswerReview(page, answerLink);
        await assertSameDocument(page);
        assert.equal(
            await page.getByTestId("answer-review-panel").getAttribute("data-review-status"),
            "ready"
        );
        await recordReview(page);
        const recorded = await storedGame(page);
        assert.equal(recorded.clues.length, 1);
        assert.equal(recorded.clues[0].reference, question.reference);
        assert.equal(recorded.pendingQuestions.length, 0);
    } finally {
        await devices.close();
    }
});

test("invalid, unsupported, unknown and unreadable answer links explain themselves and leave the active game unchanged", { timeout: 60_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: CENTER },
        },
    });
    try {
        const page = devices.seeker.page;
        const question = await askRadarShare(page);
        const unknownLink = deployedUrl(
            buildAnswerLink({ reference: "missing-question-ref", answer: "keep" })
        ).href;
        const cases: Array<{
            href: string;
            status: string;
            message: RegExp;
        }> = [
            {
                href: new URL("#answer=***", MAP_URL).href,
                status: "unreadable",
                message: /couldn’t be read/,
            },
            {
                href: new URL(
                    payloadHash({
                        version: 2,
                        reference: question.reference,
                        answer: "keep",
                    }),
                    MAP_URL
                ).href,
                status: "unsupported-version",
                message: /newer version/,
            },
            {
                href: new URL(
                    payloadHash({
                        version: 1,
                        reference: question.reference,
                        answer: "maybe",
                    }),
                    MAP_URL
                ).href,
                status: "invalid",
                message: /isn’t valid/,
            },
            {
                href: unknownLink,
                status: "unknown",
                message: /doesn’t match a question awaiting an answer/,
            },
        ];
        await markSameDocument(page);
        for (const entry of cases) {
            await openAnswerReview(page, entry.href);
            await assertSameDocument(page);
            assert.equal(
                await page
                    .getByTestId("answer-review-panel")
                    .getAttribute("data-review-status"),
                entry.status
            );
            assert.match(
                await page.getByTestId("answer-review-error").innerText(),
                entry.message
            );
            assert.equal(await page.getByTestId("answer-review-record").count(), 0);
            const saved = await storedGame(page);
            assert.equal(saved.clues.length, 0);
            assert.equal(saved.pendingQuestions.length, 1);
            assert.equal(saved.pendingQuestions[0].id, question.reference);
            await dismissReview(page);
            assert.equal(new URL(page.url()).hash, "");
        }
        await assertSameDocument(page);
        assert.equal(await page.getByTestId("remaining-percent").isVisible(), true);
    } finally {
        await devices.close();
    }
});
