import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";

import { HIDER_LOCATION_STORAGE_KEY } from "../src/utils/hiderLocation.ts";
import { MAP_URL, configureGeolocation } from "./exchangeHarness.ts";
import {
    CHINESE_HOSPITAL,
    CHINESE_HOSPITAL_PIN,
    landmarkMatchingQuestion,
    openQuestion,
    questionLink,
} from "./hiderQuestionFixtures.ts";
import {
    confirmPinCandidate,
    waitForPinState,
} from "./hiderRenderedHelpers.ts";
import { launchPage } from "./thermometerHost.ts";

const LONG_NAME =
    "San Francisco General Hospital and Trauma Center — Extremely Long Community Health Campus Name That Wraps On A 320 Pixel Sheet";

async function assertNoHorizontalOverflow(page: Page, label: string) {
    const overflow = await page.evaluate(() => {
        const root = document.documentElement;
        const panel = document.querySelector('[data-testid="clue-panel-body"]');
        return {
            document: root.scrollWidth - window.innerWidth,
            panel: panel instanceof HTMLElement ? panel.scrollWidth - panel.clientWidth : 0,
        };
    });
    assert.ok(overflow.document <= 1, `${label}: page does not scroll horizontally (${overflow.document}px)`);
    assert.ok(overflow.panel <= 1, `${label}: panel does not scroll horizontally (${overflow.panel}px)`);
}

test("guided Hider flow keeps one decision per screen and fits 320px without horizontal scrolling", {
    timeout: 90_000,
}, async () => {
    const question = landmarkMatchingQuestion("guided-320-ref", {
        landmark: CHINESE_HOSPITAL,
        name: LONG_NAME,
    });
    const device = await launchPage({
        url: questionLink(question),
        viewport: { width: 320, height: 640 },
        geolocation: { mode: "fresh", point: CHINESE_HOSPITAL_PIN },
        handoff: "unavailable",
    });
    const { page } = device;
    try {
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        await waitForPinState(page, "candidate");
        const panel = page.locator('[data-testid="hider-question-panel"]');
        assert.equal(await panel.getAttribute("data-hider-step"), "location");
        assert.match(
            await panel.locator("h3").innerText(),
            /1\/3[\s\S]*Set private location/
        );
        assert.equal(await page.locator('[data-testid="hider-answer-section"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-share-section"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').count(), 0);
        assert.ok(
            await page.locator('[data-testid="hider-confirm-pin"] svg').count() > 0,
            "location action uses an icon"
        );
        await assertNoHorizontalOverflow(page, "location");

        await confirmPinCandidate(page);
        assert.equal(await panel.getAttribute("data-hider-step"), "answer");
        assert.match(
            await panel.locator("h3").innerText(),
            /2\/3[\s\S]*Review suggested answer/
        );
        assert.equal(await page.locator('[data-testid="hider-answer-section"]').count(), 1);
        assert.equal(await page.locator('[data-testid="hider-share-section"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').count(), 0);
        assert.ok(await page.locator('[data-testid="hider-answer-keep"] svg').count() > 0);
        await assertNoHorizontalOverflow(page, "answer");

        await page.locator('[data-testid="hider-answer-keep"]').click();
        assert.match(
            await panel.locator("h3").innerText(),
            /2\/3[\s\S]*Confirm your answer/
        );
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').count(), 0);
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="keep"]').waitFor();

        assert.equal(await panel.getAttribute("data-hider-step"), "share");
        assert.match(
            await panel.locator("h3").innerText(),
            /3\/3[\s\S]*Share confirmed answer/
        );
        assert.equal(await page.locator('[data-testid="hider-answer-section"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-confirm-answer"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').isEnabled(), true);
        await assertNoHorizontalOverflow(page, "share");

        await page.locator('[data-testid="hider-answer-handoff-share"]').click();
        await page.locator('[data-testid="hider-answer-handoff-fallback"]').waitFor();
        await assertNoHorizontalOverflow(page, "share fallback");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("guided Hider flow reuses a confirmed pin and skips location for manual answers", {
    timeout: 90_000,
}, async () => {
    const device = await launchPage({
        url: MAP_URL.href,
        geolocation: { mode: "fixed", point: CHINESE_HOSPITAL_PIN },
    });
    const { page } = device;
    try {
        await page.evaluate(
            ([key, value]) => localStorage.setItem(key, JSON.stringify(value)),
            [HIDER_LOCATION_STORAGE_KEY, CHINESE_HOSPITAL_PIN]
        );
        const question = landmarkMatchingQuestion("guided-reuse-ref", {
            landmark: CHINESE_HOSPITAL,
        });
        await device.openUrl(questionLink(question));
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        const panel = page.locator('[data-testid="hider-question-panel"]');
        await waitForPinState(page, "confirmed");
        assert.equal(await panel.getAttribute("data-hider-step"), "answer");
        assert.match(await panel.locator("h3").innerText(), /2\/3[\s\S]*Review suggested answer/);
        assert.equal(await page.locator('[data-testid="hider-pin-section"]').count(), 0);
        assert.equal(
            await page.getByRole("button", { name: "Edit Location" }).count(),
            1,
            "the completed location step stays editable"
        );
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').count(), 0);

        // Editing the confirmed pin keeps the trail and returns to the answer step.
        await page.getByRole("button", { name: "Edit Location" }).click();
        await waitForPinState(page, "candidate");
        assert.equal(await panel.getAttribute("data-hider-step"), "location");
        await page.locator('[data-testid="hider-cancel-pin"]').click();
        await waitForPinState(page, "confirmed");
        assert.equal(await panel.getAttribute("data-hider-step"), "answer");

        // A manual answer without a location skips the location step entirely.
        await page.evaluate((key) => localStorage.removeItem(key), HIDER_LOCATION_STORAGE_KEY);
        await configureGeolocation(page, { mode: "denied" });
        await openQuestion(
            device,
            landmarkMatchingQuestion("guided-manual-ref", { landmark: CHINESE_HOSPITAL })
        );
        await waitForPinState(page, "denied");
        assert.equal(await panel.getAttribute("data-hider-step"), "location");
        await page.locator('[data-testid="hider-answer-manually"]').click();
        assert.equal(await panel.getAttribute("data-hider-step"), "answer");
        assert.match(await panel.locator("h3").innerText(), /1\/2[\s\S]*Choose your answer/);
        assert.equal(await page.getByRole("button", { name: "Edit Location" }).count(), 0);
        assert.equal(await page.locator('[data-testid="hider-suggestion"]').innerText(), "No suggestion available");
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').count(), 0);
        await page.locator('[data-testid="hider-answer-exclude"]').click();
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="exclude"]').waitFor();
        assert.equal(await panel.getAttribute("data-hider-step"), "share");
        assert.match(await panel.locator("h3").innerText(), /2\/2[\s\S]*Share confirmed answer/);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').isEnabled(), true);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
