import assert from "node:assert/strict";
import test from "node:test";

import {
    DISTRICT_FEATURES,
    DISTRICT_OUTSIDE,
    DISTRICT_PIN_ONE,
    DISTRICT_PIN_TWO,
    DISTRICT_REVISION,
    DISTRICT_SHARED_EDGE,
    districtMatchingQuestion,
    makeDistrictFeatureCollection,
    openQuestion,
} from "./hiderQuestionFixtures.ts";
import {
    confirmPinCandidate,
    placeFreshDevicePin,
    revealDetails,
    waitForPinState,
} from "./hiderRenderedHelpers.ts";
import { launchPage } from "./thermometerHost.ts";

test("Matching district question links use controlled map data for Same, Different, metadata revisions, shared boundaries, outside coverage, and missing data", {
    timeout: 90_000,
}, async () => {
    const device = await launchPage({
        geolocation: { mode: "fresh", point: DISTRICT_PIN_ONE },
    });
    const { page } = device;
    try {
        await page.evaluate(() => localStorage.clear());
        const cdp = await device.context.newCDPSession(page);
        await cdp.send("Network.clearBrowserCache");

        let districtPayload: unknown = DISTRICT_FEATURES;
        let districtAvailable = true;
        await device.context.route("**/data/sf-supervisor-districts.geojson", async (route) => {
            if (!districtAvailable) {
                await route.fulfill({
                    status: 500,
                    contentType: "application/json",
                    body: "{}",
                    headers: { "cache-control": "no-store" },
                });
                return;
            }
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(districtPayload),
                headers: { "cache-control": "no-store" },
            });
        });

        const first = districtMatchingQuestion(
            "district-matching-same-ref",
            DISTRICT_REVISION,
            1,
            "Seeker district override"
        );
        await openQuestion(device, first);
        await waitForPinState(page, "candidate");
        await confirmPinCandidate(page);
        await page.locator('[data-testid="hider-suggestion"]').filter({ hasText: /Suggested answer: Same/ }).waitFor();
        await revealDetails(page, "hider-assistance-details");
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "keep"
        );
        assert.equal(
            await page.locator('[data-testid="hider-matching-selection-name"]').innerText(),
            "Seeker district override"
        );
        assert.equal(
            await page.locator('[data-testid="hider-matching-match"]').innerText(),
            "District 1"
        );
        assert.equal(await page.locator('[data-testid="hider-district-label"]').count(), 11);
        assert.equal(
            await page.locator('[data-testid="hider-district-label"][data-selected="true"]').getAttribute("data-district-number"),
            "1"
        );
        assert.equal(
            await page.locator('[data-testid="hider-district-label"][data-hider-match="true"]').getAttribute("data-district-number"),
            "1"
        );
        assert.equal(await page.locator('[data-testid="hider-assistance-explanation"]').count(), 0);

        // Different uses district containment for the confirmed pin.
        await placeFreshDevicePin(page, DISTRICT_PIN_TWO);
        await page.locator('[data-testid="hider-suggestion"]').filter({ hasText: /Suggested answer: Different/ }).waitFor();
        await revealDetails(page, "hider-assistance-details");
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "exclude"
        );
        assert.equal(
            await page.locator('[data-testid="hider-matching-match"]').innerText(),
            "District 2"
        );
        assert.equal(
            await page.locator('[data-testid="hider-district-label"][data-selected="true"]').getAttribute("data-district-number"),
            "1"
        );
        assert.equal(
            await page.locator('[data-testid="hider-district-label"][data-hider-match="true"]').getAttribute("data-district-number"),
            "2"
        );

        // Unrelated metadata changes keep the relevant district revision compatible.
        districtPayload = makeDistrictFeatureCollection({
            sup_dist_name: "Renamed District",
            data_as_of: "2099-01-01",
            note: "unrelated metadata",
        });
        await openQuestion(device, districtMatchingQuestion(
            "district-matching-metadata-ref",
            DISTRICT_REVISION,
            2,
            "Manual District Two override"
        ));
        await waitForPinState(page, "confirmed");
        await page.locator('[data-testid="hider-suggestion"]').filter({ hasText: /Suggested answer: Same/ }).waitFor();
        await revealDetails(page, "hider-assistance-details");
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "keep"
        );
        assert.equal(
            await page.locator('[data-testid="hider-matching-selection-name"]').innerText(),
            "Manual District Two override"
        );
        assert.equal(
            await page.locator('[data-testid="hider-matching-match"]').innerText(),
            "District 2"
        );
        assert.equal(
            await page.locator('[data-testid="hider-district-label"][data-selected="true"]').getAttribute("data-district-number"),
            "2"
        );

        // A pin on the shared edge is inconclusive and explains both districts.
        districtPayload = DISTRICT_FEATURES;
        await placeFreshDevicePin(page, DISTRICT_SHARED_EDGE);
        await openQuestion(device, districtMatchingQuestion(
            "district-matching-boundary-ref",
            DISTRICT_REVISION,
            1
        ));
        await waitForPinState(page, "confirmed");
        await page.locator('[data-testid="hider-suggestion"]').filter({ hasText: "No suggestion available" }).waitFor();
        await revealDetails(page, "hider-assistance-details");
        const boundaryExplanation = page.locator('[data-testid="hider-assistance-explanation"]');
        await boundaryExplanation.filter({ hasText: /boundary/i }).waitFor();
        assert.match(await boundaryExplanation.innerText(), /District 1 and District 2/);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "none"
        );
        assert.equal(await page.locator('[data-testid="hider-matching-match"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').getAttribute("data-suggested"), "false");
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').getAttribute("data-suggested"), "false");

        // A pin outside all district boundaries is also inconclusive, never Different.
        await placeFreshDevicePin(page, DISTRICT_OUTSIDE);
        await revealDetails(page, "hider-assistance-details");
        await page.locator('[data-testid="hider-assistance-explanation"]')
            .filter({ hasText: /outside the Matching district boundaries/i })
            .waitFor();
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "none"
        );
        assert.equal(await page.locator('[data-testid="hider-matching-match"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').isEnabled(), true);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "none"
        );

        // Missing district data stays readable and manual, with no invented feature.
        districtAvailable = false;
        await openQuestion(device, districtMatchingQuestion(
            "district-matching-missing-ref",
            DISTRICT_REVISION,
            1
        ));
        await waitForPinState(page, "confirmed");
        await page.locator('[data-testid="hider-suggestion"]').filter({ hasText: "No suggestion available" }).waitFor();
        await revealDetails(page, "hider-assistance-details");
        const missingExplanation = page.locator('[data-testid="hider-assistance-explanation"]');
        await missingExplanation.filter({ hasText: /missing or unusable/i }).waitFor();
        assert.equal(await page.locator('[data-testid="hider-district-label"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-matching-match"]').count(), 0);
        assert.equal(
            await page.locator('[data-testid="hider-matching-selection-name"]').innerText(),
            "District 1"
        );
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "none"
        );
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').isEnabled(), true);
        await page.locator('[data-testid="hider-answer-exclude"]').click();
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="exclude"]').waitFor();
        assert.equal(
            await page.locator('[data-testid="hider-answer-handoff-share"]').isEnabled(),
            true
        );
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
