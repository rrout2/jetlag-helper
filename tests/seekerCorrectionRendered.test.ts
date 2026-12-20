import assert from "node:assert/strict";
import test from "node:test";

import { buildAnswerLink } from "../src/utils/shareLinks.ts";
import { deployedUrl } from "./exchangeHarness.ts";
import {
    advance,
    advanceRadarToPreview,
    askRadarShare,
    assertSameDocument,
    dismissReview,
    markSameDocument,
    openAnswerReview,
    questionFromMessage,
    recordReview,
    shareHandoff,
} from "./seekerRenderedHelpers.ts";
import { launchIsolatedDevices } from "./thermometerHost.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };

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
        await advanceRadarToPreview(page);
        await page.getByTestId("radar-replace-pending").click();
        await advance(page);
        await page.getByTestId("pending-replacement-notice").waitFor();
        assert.match(
            await page.getByTestId("pending-replacement-notice").innerText(),
            /Tell the Hider to use the new link/
        );
        assert.match(
            await page.getByTestId("pending-panel-detail").innerText(),
            /2\.5 mi/,
            "the replacement waiting row shows the corrected radius"
        );

        const secondMessage = await shareHandoff(page, "text-handoff-share");
        await advance(page);
        const { link: secondLink, linkObj: secondParsed } =
            questionFromMessage(secondMessage);
        const secondRef = secondParsed.reference;
        assert.notEqual(secondRef, first.reference);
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
        assert.equal(await page.getByTestId("answer-summary").count(), 0);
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
        await advanceRadarToPreview(page);
        await page.getByTestId("radar-replace-pending").click();
        await advance(page);
        await page.getByTestId("pending-replacement-notice").waitFor();
        const thirdMessage = await shareHandoff(page, "text-handoff-share");
        await advance(page);
        const { link: thirdLink, linkObj: thirdParsed } =
            questionFromMessage(thirdMessage);
        const thirdRef = thirdParsed.reference;
        assert.notEqual(thirdRef, secondRef);
        assert.equal(
            thirdParsed.question.kind === "radar" && thirdParsed.question.radiusMiles,
            3
        );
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

        const thirdAnswer = deployedUrl(
            buildAnswerLink({ reference: thirdRef, answer: "keep" })
        ).href;
        await markSameDocument(page);
        await openAnswerReview(page, thirdAnswer);
        await assertSameDocument(page);
        await page.getByText("Question details", { exact: true }).click();
        assert.match(
            await page.getByTestId("answer-review-question").innerText(),
            /Radius: 3 miles/
        );
        await recordReview(page);
        assert.equal(
            await page.getByTestId("answer-summary").getAttribute("data-answer"),
            "keep"
        );
        assert.equal(await page.getByTestId("pending-indicator").count(), 0);
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*1/);
        await page.getByTestId("nav-clues").click();
        await advance(page);
        assert.equal(await page.getByTestId("clue-row").count(), 1);
        await page.getByTestId("clue-expand").click();
        assert.match(
            await page.getByTestId("clue-details").innerText(),
            /3 mi[\s\S]*Yes, inside/
        );
    } finally {
        await devices.close();
    }
});
