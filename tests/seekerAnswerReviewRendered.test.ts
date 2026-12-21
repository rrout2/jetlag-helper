import assert from "node:assert/strict";
import test from "node:test";

import { buildAnswerLink } from "../src/utils/shareLinks.ts";
import { MAP_URL, deployedUrl } from "./exchangeHarness.ts";
import {
    advance,
    advanceRadarToPreview,
    askRadarShare,
    assertSameDocument,
    dismissReview,
    markSameDocument,
    openAnswerReview,
    recordReview,
} from "./seekerRenderedHelpers.ts";
import { launchIsolatedDevices } from "./thermometerHost.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };

function payloadHash(payload: unknown): string {
    return `#answer=${Buffer.from(JSON.stringify(payload)).toString("base64url")}`;
}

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
        const reviewShellExits = await page.evaluate(() =>
            ["clue-panel-close", "pending-panel-close"].filter((testId) => {
                const element = document.querySelector<HTMLElement>(
                    `[data-testid="${testId}"]`
                );
                if (!element) return false;
                const rect = element.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0;
            }).length
        );
        assert.equal(reviewShellExits, 1, "answer review keeps one shell exit control");
        assert.equal(await page.getByTestId("answer-review-dismiss").isVisible(), true);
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
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "1"
        );
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*0/);

        // Reopening the exact generated reply in the same document triggers
        // review again, without a manual reload.
        await markSameDocument(page);
        await openAnswerReview(page, probedAnswerLink.href);
        await assertSameDocument(page);
        await recordReview(page);
        assert.equal(new URL(page.url()).search, "?probe=1");
        assert.equal(new URL(page.url()).hash, "");
        await assertSameDocument(page);
        assert.equal(
            await page.getByTestId("answer-summary").getAttribute("data-answer"),
            "keep"
        );
        assert.equal(await page.getByTestId("pending-indicator").count(), 0);
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*1/);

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
        assert.equal(await page.getByTestId("answer-summary").count(), 0);
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "1"
        );
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*0/);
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
        await advanceRadarToPreview(page);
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
        await page.getByText("Question details", { exact: true }).click();
        assert.match(
            await page.getByTestId("answer-review-question").innerText(),
            /Radius: 1 mile/,
            "correction draft does not change the awaiting payload before replace"
        );
        await dismissReview(page);
        assert.equal(new URL(page.url()).hash, "");
        await assertSameDocument(page);
        await page
            .locator('[data-testid="clue-panel-body"][data-panel-view="radar"]')
            .waitFor();
        await page
            .locator('[data-testid="radar-form"][data-guided-step="radius"]')
            .waitFor();
        assert.equal(await page.getByTestId("radar-radius").inputValue(), "2.5");
        await advanceRadarToPreview(page);
        assert.equal(await page.getByTestId("radar-replace-pending").isVisible(), true);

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
        assert.equal(await page.getByTestId("answer-summary").count(), 0);
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*0/);
    } finally {
        await devices.close();
    }
});
test("the shell close during an interrupted correction closes the workspace and preserves its independent draft", { timeout: 60_000 }, async () => {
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

        // The pending detail owns the shell until it is closed; Ask is
        // intentionally unavailable there.
        await page.getByTestId("pending-panel-close").click();
        // Build a separate Radar draft before borrowing the form for a
        // correction of the awaiting question.
        await page.getByTestId("nav-ask").click();
        await advance(page);
        await page.getByTestId("ask-radar").click();
        await advance(page);
        await page
            .locator('[data-testid="radar-form"][data-guided-step="radius"]')
            .waitFor();
        await page.getByTestId("radar-radius").fill("2.5");
        await advance(page);
        await page.getByTestId("radar-radius-continue").click();
        await advance(page);
        await page
            .locator('[data-testid="radar-form"][data-guided-step="origin"]')
            .waitFor();
        await page.waitForFunction(() =>
            document.querySelector('[data-testid="radar-center-status"]')?.textContent?.includes(
                "lat, lng"
            )
        );

        // Close the draft workspace before opening Clues; the idle dock is
        // intentionally hidden while a question is active.
        await page.getByTestId("nav-ask").click();
        await page.getByTestId("nav-clues").click();
        await advance(page);
        await page.getByTestId("pending-open").first().click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        await page.getByTestId("pending-correct").click();
        await advance(page);
        await page.getByTestId("radar-radius").fill("3.5");
        await advance(page);
        await advanceRadarToPreview(page);
        assert.equal(await page.getByTestId("radar-replace-pending").isEnabled(), true);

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

        // X is the panel shell close: it leaves the workspace rather than
        // restoring the suspended correction like Dismiss does.
        await page.getByTestId("clue-panel-close").click();
        await page.getByTestId("answer-review-panel").waitFor({ state: "detached" });
        await page.getByTestId("clue-panel-body").waitFor({ state: "detached" });
        assert.equal(new URL(page.url()).hash, "");
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "1"
        );
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*0/);

        await page.getByTestId("nav-ask").click();
        await advance(page);
        await page.getByTestId("ask-panel").waitFor();
        await page.getByTestId("draft-banner").waitFor();
        assert.match(await page.getByTestId("draft-banner").innerText(), /2\.5 mi/);
        await page.getByTestId("draft-resume").click();
        await advance(page);
        await page.getByTestId("radar-form").waitFor();
        assert.equal(await page.getByTestId("radar-radius").inputValue(), "2.5");
        assert.equal(await page.getByTestId("radar-replace-pending").count(), 0);
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "1"
        );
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
            await dismissReview(page);
            assert.equal(new URL(page.url()).hash, "");
            assert.equal(
                await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
                "1"
            );
            assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*0/);
        }
        await assertSameDocument(page);
        assert.equal(await page.getByTestId("remaining-percent").isVisible(), true);
    } finally {
        await devices.close();
    }
});
