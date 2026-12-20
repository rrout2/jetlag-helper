import assert from "node:assert/strict";
import test from "node:test";

import { buildAnswerLink } from "../src/utils/shareLinks.ts";
import { deployedUrl } from "./exchangeHarness.ts";
import {
    advance,
    askRadarShare,
    assertSameDocument,
    dismissReview,
    markSameDocument,
    openAnswerReview,
    recordReview,
} from "./seekerRenderedHelpers.ts";
import { launchIsolatedDevices } from "./thermometerHost.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };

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
        assert.equal(await page.getByTestId("pending-indicator").count(), 0);
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*0/);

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
        await dismissReview(page);
        assert.equal(new URL(page.url()).hash, "");
        assert.equal(await page.getByTestId("pending-indicator").count(), 0);
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*0/);

        // Viewing the archived game never makes its pending question active.
        await page.getByRole("button", { name: "Map settings" }).click();
        await page.getByTestId("settings-panel").waitFor();
        assert.equal(await page.getByTestId("archive-row").count(), 1);
        await page.getByTestId("archive-view").click();
        await page.getByTestId("archive-details").waitFor();
        assert.equal(await page.getByTestId("pending-indicator").count(), 0);
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*0/);
        await page.getByTestId("archive-restore").click();
        await advance(page);
        await page.getByTestId("settings-panel").waitFor({ state: "detached" });
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "1"
        );
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*0/);

        await markSameDocument(page);
        await openAnswerReview(page, answerLink);
        await assertSameDocument(page);
        assert.equal(
            await page.getByTestId("answer-review-panel").getAttribute("data-review-status"),
            "ready"
        );
        await recordReview(page);
        assert.equal(
            await page.getByTestId("answer-summary").getAttribute("data-answer"),
            "keep"
        );
        assert.equal(await page.getByTestId("pending-indicator").count(), 0);
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*1/);
    } finally {
        await devices.close();
    }
});
