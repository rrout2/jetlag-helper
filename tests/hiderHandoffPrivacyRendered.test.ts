import assert from "node:assert/strict";
import test from "node:test";

import { readExchange } from "./exchangeHarness.ts";
import {
    CHINESE_HOSPITAL,
    CHINESE_HOSPITAL_PIN,
    HOSPITAL_REVISION,
    OTHER_HOSPITAL,
    createRadarQuestion,
    createThermometerQuestion,
    landmarkMatchingQuestion,
    openQuestion,
    questionLink,
} from "./hiderQuestionFixtures.ts";
import {
    assertNoPrivateText,
    confirmAndCaptureMessage,
    confirmPinCandidate,
    revealDetails,
    waitForPinState,
} from "./hiderRenderedHelpers.ts";
import { launchPage } from "./thermometerHost.ts";

test("Hider outgoing messages, copied text, and answer payloads expose only shareable fields and the confirmed answer", {
    timeout: 75_000,
}, async () => {
    const pin = CHINESE_HOSPITAL_PIN;
    const pinFormatted = `${pin.latitude.toFixed(5)}, ${pin.longitude.toFixed(5)}`;
    const radar = createRadarQuestion("radar-privacy-ref", {
        latitude: 37.7749,
        longitude: -122.4194,
    }, 0.5);
    const device = await launchPage({
        url: questionLink(radar),
        geolocation: { mode: "fresh", point: pin },
    });
    const { page } = device;
    try {
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        await confirmPinCandidate(page);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "exclude"
        );

        // An unconfirmed choice cannot leave the device.
        await page.locator('[data-testid="hider-answer-keep"]').click();
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-copy"]').count(), 0);
        let exchange = await readExchange(page);
        assert.equal(exchange.handoff.calls.length, 0);
        assert.equal(exchange.clipboard.calls.length, 0);

        const radarMessage = await confirmAndCaptureMessage(page, "keep", radar.reference);
        assert.match(radarMessage, /Center: 37\.77490, -122\.41940/);
        assert.match(radarMessage, /Radius: 0\.5 miles/);
        assert.match(radarMessage, /Answer: Yes, inside/);
        assertNoPrivateText(radarMessage, [
            String(pin.latitude),
            String(pin.longitude),
            pinFormatted,
            "distance",
            "away",
        ]);

        const matching = landmarkMatchingQuestion("matching-privacy-ref", {
            landmark: OTHER_HOSPITAL,
        });
        await openQuestion(device, matching);
        await waitForPinState(page, "confirmed");
        await revealDetails(page, "hider-assistance-details");
        await page.locator('[data-testid="hider-matching-match"]').filter({ hasText: CHINESE_HOSPITAL.name ?? "" }).waitFor();
        const matchingMessage = await confirmAndCaptureMessage(page, "exclude", matching.reference);
        assert.match(matchingMessage, /Category: Hospitals/);
        assert.match(matchingMessage, new RegExp(`Selected landmark: ${OTHER_HOSPITAL.name}`));
        assert.match(matchingMessage, /Answer: No, different/);
        assertNoPrivateText(matchingMessage, [
            String(pin.latitude),
            String(pin.longitude),
            pinFormatted,
            CHINESE_HOSPITAL.name ?? "",
            "distance",
            "away",
            HOSPITAL_REVISION,
        ]);
        assert.equal(matchingMessage.includes("Your nearest match"), false);

        const thermometer = createThermometerQuestion("thermometer-privacy-ref", {
            start: { latitude: 37.76, longitude: -122.46 },
            finish: { latitude: 37.76, longitude: -122.40 },
        });
        await openQuestion(device, thermometer);
        await waitForPinState(page, "confirmed");
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "keep"
        );
        const thermometerMessage = await confirmAndCaptureMessage(page, "keep", thermometer.reference);
        assert.match(thermometerMessage, /Start: 37\.76000, -122\.46000/);
        assert.match(thermometerMessage, /Finish: 37\.76000, -122\.40000/);
        assert.match(thermometerMessage, /Answer: Hotter/);
        assertNoPrivateText(thermometerMessage, [
            String(pin.latitude),
            String(pin.longitude),
            pinFormatted,
            "distance",
            "away",
            "miles",
        ]);
        exchange = await readExchange(page);
        assert.ok(exchange.clipboard.text);
        assert.equal(exchange.clipboard.calls.every((call) => call.outcome === "succeeded"), true);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
