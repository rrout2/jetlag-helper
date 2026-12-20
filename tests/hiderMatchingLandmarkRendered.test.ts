import assert from "node:assert/strict";
import test from "node:test";

import { AQUARIUMS, HOSPITALS } from "../src/consts/coordinates.ts";
import { MapStatus } from "../src/consts/mapLayers.ts";
import {
    AQUARIUM_REVISION,
    CHINESE_HOSPITAL,
    CHINESE_HOSPITAL_PIN,
    HOSPITAL_REVISION,
    OTHER_HOSPITAL,
    TIE_POINT,
    landmarkMatchingQuestion,
    openQuestion,
    questionLink,
} from "./hiderQuestionFixtures.ts";
import {
    clearPin,
    confirmPinCandidate,
    placeFreshDevicePin,
    revealDetails,
    waitForPinState,
} from "./hiderRenderedHelpers.ts";
import { configureGeolocation } from "./exchangeHarness.ts";
import { launchPage } from "./thermometerHost.ts";

test("Matching landmark question links cover conclusive, override, revision, unresolved, tied, and no-pin cases", {
    timeout: 90_000,
}, async () => {
    const first = landmarkMatchingQuestion("matching-landmark-same-ref", {
        landmark: CHINESE_HOSPITAL,
    });
    const device = await launchPage({
        url: questionLink(first),
        geolocation: { mode: "fresh", point: CHINESE_HOSPITAL_PIN },
    });
    const { page } = device;
    try {
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        await confirmPinCandidate(page);

        // Same.
        await page.locator('[data-testid="hider-suggestion"]').filter({ hasText: /Suggested answer: Same/ }).waitFor();
        await revealDetails(page, "hider-assistance-details");
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "keep"
        );
        assert.equal(
            await page.locator('[data-testid="hider-matching-selection-name"]').innerText(),
            CHINESE_HOSPITAL.name
        );
        assert.equal(
            await page.locator('[data-testid="hider-matching-match"]').innerText(),
            CHINESE_HOSPITAL.name
        );
        assert.equal(await page.locator('[data-testid="hider-assistance-explanation"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-landmark-marker"]').count(), HOSPITALS.length);
        assert.equal(await page.locator('[data-testid="hider-landmark-marker"][data-selected="true"]').count(), 1);
        assert.equal(await page.locator('[data-testid="hider-landmark-marker"][data-hider-match="true"]').count(), 1);
        assert.equal(
            await page.locator('[data-testid="hider-landmark-marker"][data-selected="true"]').getAttribute("data-landmark-name"),
            CHINESE_HOSPITAL.name
        );

        // Different.
        await openQuestion(device, landmarkMatchingQuestion("matching-landmark-different-ref", {
            landmark: OTHER_HOSPITAL,
        }));
        await waitForPinState(page, "confirmed");
        await page.locator('[data-testid="hider-suggestion"]').filter({ hasText: /Suggested answer: Different/ }).waitFor();
        await revealDetails(page, "hider-assistance-details");
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "exclude"
        );
        assert.equal(
            await page.locator('[data-testid="hider-matching-selection-name"]').innerText(),
            OTHER_HOSPITAL.name
        );
        assert.equal(
            await page.locator('[data-testid="hider-matching-match"]').innerText(),
            CHINESE_HOSPITAL.name
        );
        assert.equal(
            await page.locator('[data-testid="hider-landmark-marker"][data-selected="true"]').getAttribute("data-landmark-name"),
            OTHER_HOSPITAL.name
        );
        assert.equal(
            await page.locator('[data-testid="hider-landmark-marker"][data-hider-match="true"]').getAttribute("data-landmark-name"),
            CHINESE_HOSPITAL.name
        );

        // Manual Seeker override label still resolves the exact selected landmark.
        const overrideLabel = "Seeker manual override — CPMC Davies";
        await openQuestion(device, landmarkMatchingQuestion("matching-landmark-override-ref", {
            landmark: OTHER_HOSPITAL,
            name: overrideLabel,
        }));
        await waitForPinState(page, "confirmed");
        await page.locator('[data-testid="hider-suggestion"]').filter({ hasText: /Suggested answer: Different/ }).waitFor();
        await revealDetails(page, "hider-assistance-details");
        assert.equal(
            await page.locator('[data-testid="hider-matching-selection-name"]').innerText(),
            overrideLabel
        );
        assert.equal(
            await page.locator('[data-testid="hider-landmark-marker"][data-selected="true"]').getAttribute("data-landmark-name"),
            OTHER_HOSPITAL.name
        );

        // Unknown revision still offers only manual answers, with an explanation.
        await openQuestion(device, landmarkMatchingQuestion("matching-landmark-unknown-ref", {
            landmark: CHINESE_HOSPITAL,
            revision: null,
        }));
        await waitForPinState(page, "confirmed");
        await page.locator('[data-testid="hider-suggestion"]').filter({ hasText: "No suggestion available" }).waitFor();
        await revealDetails(page, "hider-assistance-details");
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "none"
        );
        assert.match(
            await page.locator('[data-testid="hider-assistance-explanation"]').innerText(),
            /revision for this question is unknown/i
        );
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').isEnabled(), true);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "none"
        );

        // A differing revision blocks the suggestion even when the selection resolves.
        await openQuestion(device, landmarkMatchingQuestion("matching-landmark-mismatch-ref", {
            landmark: CHINESE_HOSPITAL,
            revision: "m5-device-data-differs",
        }));
        await waitForPinState(page, "confirmed");
        await page.locator('[data-testid="hider-suggestion"]').filter({ hasText: "No suggestion available" }).waitFor();
        await revealDetails(page, "hider-assistance-details");
        assert.match(
            await page.locator('[data-testid="hider-assistance-explanation"]').innerText(),
            /different revision/i
        );
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "none"
        );
        assert.equal(await page.locator('[data-testid="hider-landmark-marker"][data-selected="true"]').count(), 1);
        assert.equal(
            await page.locator('[data-testid="hider-matching-selection-name"]').innerText(),
            CHINESE_HOSPITAL.name
        );
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').getAttribute("data-suggested"), "false");
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "none"
        );
        await page.locator('[data-testid="hider-answer-exclude"]').click();
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="exclude"]').waitFor();

        // Unresolved selection with a matching revision never substitutes another landmark.
        await openQuestion(device, landmarkMatchingQuestion("matching-landmark-unresolved-ref", {
            landmark: CHINESE_HOSPITAL,
            id: "landmark:6:0:0",
            name: "Missing Clinic",
            revision: HOSPITAL_REVISION,
        }));
        await waitForPinState(page, "confirmed");
        await page.locator('[data-testid="hider-suggestion"]').filter({ hasText: "No suggestion available" }).waitFor();
        await revealDetails(page, "hider-assistance-details");
        assert.match(
            await page.locator('[data-testid="hider-assistance-explanation"]').innerText(),
            /Missing Clinic[\s\S]*could not be found|could not be found[\s\S]*Missing Clinic/i
        );
        assert.equal(
            await page.locator('[data-testid="hider-matching-selection-name"]').innerText(),
            "Missing Clinic"
        );
        assert.equal(await page.locator('[data-testid="hider-landmark-marker"][data-selected="true"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').isEnabled(), true);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "none"
        );

        // No pin is an inconclusive manual-answer case.
        await clearPin(page);
        await configureGeolocation(page, { mode: "denied" });
        await openQuestion(device, landmarkMatchingQuestion("matching-landmark-no-pin-ref", {
            landmark: CHINESE_HOSPITAL,
        }));
        await waitForPinState(page, "denied");
        assert.equal(await page.locator('[data-testid="hider-pin"]').count(), 0);
        await page.locator('[data-testid="hider-answer-manually"]').click();
        await page.locator('[data-testid="hider-suggestion"]').filter({ hasText: "No suggestion available" }).waitFor();
        await revealDetails(page, "hider-assistance-details");
        assert.match(
            await page.locator('[data-testid="hider-assistance-explanation"]').innerText(),
            /Add and confirm your Hider location/
        );
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').isEnabled(), true);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "none"
        );

        // Tied nearest landmarks are inconclusive, explain the tie, and never suggest Different.
        await placeFreshDevicePin(page, TIE_POINT);
        const tieQuestion = landmarkMatchingQuestion("matching-landmark-tie-ref", {
            category: MapStatus.AQUARIUM,
            landmark: AQUARIUMS[0],
            revision: AQUARIUM_REVISION,
        });
        await openQuestion(device, tieQuestion);
        await waitForPinState(page, "confirmed");
        await page.locator('[data-testid="hider-suggestion"]').filter({ hasText: "No suggestion available" }).waitFor();
        await revealDetails(page, "hider-assistance-details");
        const tieExplanation = await page.locator('[data-testid="hider-assistance-explanation"]').innerText();
        assert.match(tieExplanation, /More than one landmark is equally near/);
        assert.ok(tieExplanation.includes(AQUARIUMS[0].name ?? ""), tieExplanation);
        assert.ok(tieExplanation.includes(AQUARIUMS[1].name ?? ""), tieExplanation);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "none"
        );
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "none"
        );
        assert.equal(await page.locator('[data-testid="hider-matching-match"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-landmark-marker"]').count(), AQUARIUMS.length);
        assert.equal(
            await page.locator('[data-testid="hider-landmark-marker"][data-selected="true"]').getAttribute("data-landmark-name"),
            AQUARIUMS[0].name
        );
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').isEnabled(), true);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
