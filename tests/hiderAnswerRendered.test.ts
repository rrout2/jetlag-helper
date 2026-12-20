import assert from "node:assert/strict";
import test from "node:test";

import { HANDOFF_UNAVAILABLE } from "../src/utils/textHandoff.ts";
import {
    MAP_URL,
    readExchange,
    setClipboardMode,
    setHandoffMode,
} from "./exchangeHarness.ts";
import {
    createRadarQuestion,
    createThermometerQuestion,
    openQuestion,
    questionLink,
} from "./hiderQuestionFixtures.ts";
import {
    assertEqualAnswerPayload,
    confirmPinCandidate,
    readPinCoords,
    revealDetails,
    waitForExchange,
    waitForPinState,
} from "./hiderRenderedHelpers.ts";
import { launchPage } from "./thermometerHost.ts";

test("overriding an unchanged suggestion does not claim the suggestion changed", {
    timeout: 45_000,
}, async () => {
    const radar = createRadarQuestion("radar-override-warning-ref", {
        latitude: 37.7749,
        longitude: -122.4194,
    }, 0.2);
    const device = await launchPage({
        url: questionLink(radar),
        geolocation: {
            mode: "fresh",
            point: { latitude: 37.795, longitude: -122.44 },
        },
    });
    const { page } = device;
    try {
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        await confirmPinCandidate(page);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "exclude"
        );
        assert.match(
            await page.locator('[data-testid="hider-suggestion"]').innerText(),
            /Outside/
        );

        await page.locator('[data-testid="hider-answer-keep"]').click();
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="keep"]').waitFor();

        assert.equal(
            await page.locator('[data-testid="hider-suggestion-changed"]').count(),
            0,
            "an override of an unchanged suggestion is not a suggestion change"
        );
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
test("a later suggestion change is announced without replacing the confirmed answer", {
    timeout: 45_000,
}, async () => {
    const radar = createRadarQuestion("radar-suggestion-change-ref", {
        latitude: 37.7749,
        longitude: -122.4194,
    }, 0.4);
    const device = await launchPage({
        url: questionLink(radar),
        geolocation: {
            mode: "fresh",
            point: { latitude: 37.795, longitude: -122.44 },
        },
    });
    const { page } = device;
    try {
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        await confirmPinCandidate(page);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "exclude"
        );

        // Confirm the same answer the suggestion currently gives.
        await page.locator('[data-testid="hider-answer-exclude"]').click();
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="exclude"]').waitFor();
        assert.equal(await page.locator('[data-testid="hider-suggestion-changed"]').count(), 0);

        // Correct the pin to the Radar center, changing the suggestion to Inside.
        await page.getByRole("button", { name: "Edit Location" }).click();
        await page.locator('[data-testid="hider-pin-status"][data-pin-state="candidate"]').waitFor();
        const centerMarker = page.locator('[data-testid="hider-radar-center"]');
        await centerMarker.waitFor({ timeout: 4000 });
        const centerBox = await centerMarker.boundingBox();
        assert.ok(centerBox, "Radar center marker has a screen position");
        await page.mouse.click(
            centerBox.x + centerBox.width / 2,
            centerBox.y + centerBox.height / 2
        );
        const candidateCoords = await readPinCoords(page);
        await confirmPinCandidate(page);
        assert.notEqual(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "exclude",
            "confirming the corrected pin recalculates the suggestion"
        );
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "exclude",
            "a pin correction does not silently replace the confirmed answer"
        );
        assert.ok(candidateCoords.length > 0);
        await page.locator('[data-testid="hider-suggestion-changed"]').waitFor();
        assert.match(
            await page.locator('[data-testid="hider-suggestion-changed"]').innerText(),
            /suggestion changed/i
        );
        assert.equal(
            await page.locator('[data-testid="hider-answer-handoff-copy"]').isEnabled(),
            true,
            "the confirmed answer remains shareable"
        );
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
test("Hider panel closes with a Hider-specific accessible name while Seeker keeps its default", {
    timeout: 45_000,
}, async () => {
    const device = await launchPage({
        url: questionLink(createRadarQuestion("radar-close-label-ref")),
        geolocation: { mode: "denied" },
    });
    const { page } = device;
    try {
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        assert.equal(
            await page.getByRole("button", { name: "Close question panel" }).count(),
            1
        );
        assert.equal(
            await page.getByRole("button", { name: "Close clue panel" }).count(),
            0
        );
        await page.getByRole("button", { name: "Close question panel" }).click();
        await page.locator('[data-testid="hider-open-panel"]').waitFor();

        await page.goto(MAP_URL.href);
        await page.locator(".mapboxgl-canvas").waitFor();
        await page.getByTestId("nav-ask").click();
        await page.locator('[data-panel-view="ask"]').waitFor();
        assert.equal(
            await page.getByRole("button", { name: "Close clue panel" }).count(),
            1,
            "Seeker keeps the existing close label"
        );
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
test("manual answers work without a pin and changing an answer invalidates approval until reconfirmed", {
    timeout: 60_000,
}, async () => {
    const reference = "radar-manual-answer-ref";
    const device = await launchPage({
        url: questionLink(createRadarQuestion(reference)),
        geolocation: { mode: "denied" },
    });
    const { page } = device;
    try {
        await page.locator(`[data-testid="hider-question-view"][data-reference="${reference}"]`).waitFor();
        await waitForPinState(page, "denied");
        assert.equal(await page.locator('[data-testid="hider-pin"]').count(), 0);
        await page.locator('[data-testid="hider-answer-manually"]').click();
        assert.equal(await page.locator('[data-testid="hider-suggestion"]').innerText(), "No suggestion available");
        await revealDetails(page, "hider-assistance-details");
        assert.match(
            await page.locator('[data-testid="hider-assistance-explanation"]').innerText(),
            /Hider location/
        );
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-confirm-answer"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-copy"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-share-hint"]').count(), 0);

        // Selecting overrides an unavailable suggestion without confirming it.
        await page.locator('[data-testid="hider-answer-keep"]').click();
        assert.equal(
            await page.locator('[data-testid="hider-question-panel"]').getAttribute("data-hider-step"),
            "confirm"
        );
        assert.match(await page.locator('[data-testid="hider-confirmed-answer"]').innerText(), /Inside/);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "none"
        );
        assert.equal(await page.locator('[data-testid="hider-confirm-answer"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-copy"]').count(), 0);
        let exchange = await readExchange(page);
        assert.equal(exchange.handoff.calls.length, 0);
        assert.equal(exchange.clipboard.calls.length, 0, "an unconfirmed choice never reaches handoff or clipboard");

        await page.locator('[data-testid="hider-change-answer"]').click();
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').getAttribute("aria-pressed"), "true");
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "none"
        );
        await page.locator('[data-testid="hider-answer-keep"]').click();
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="keep"]').waitFor();
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-share-hint"]').count(), 0);

        await page.locator('[data-testid="hider-answer-handoff-copy"]').click();
        exchange = await waitForExchange(
            page,
            (snapshot) => snapshot.clipboard.calls.length === 1,
            "first copy"
        );
        await page.locator('[data-testid="hider-answer-handoff-status"]')
            .filter({ hasText: "Copied" })
            .waitFor();
        const firstMessage = exchange.clipboard.text as string;
        assert.match(firstMessage, /Answer: Yes, inside/);
        assertEqualAnswerPayload(firstMessage, reference, "keep");

        // Revising the answer withdraws approval and blocks sharing until reconfirmed.
        await page.locator('[data-testid="hider-change-answer"]').click();
        await page.locator('[data-testid="hider-answer-exclude"]').click();
        assert.equal(
            await page.locator('[data-testid="hider-confirmed-answer"]').getAttribute("data-confirmed"),
            "none"
        );
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "none"
        );
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-copy"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-share-hint"]').count(), 0);
        exchange = await readExchange(page);
        assert.equal(exchange.clipboard.calls.length, 1, "revising does not copy an unconfirmed answer");
        assert.equal(exchange.clipboard.text, firstMessage);

        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="exclude"]').waitFor();
        assert.match(await page.locator('[data-testid="hider-confirmed-answer"]').innerText(), /Outside/);
        await page.locator('[data-testid="hider-answer-handoff-copy"]').click();
        exchange = await waitForExchange(
            page,
            (snapshot) => snapshot.clipboard.calls.length === 2,
            "revision copy"
        );
        await page.locator('[data-testid="hider-answer-handoff-status"]')
            .filter({ hasText: "Copied" })
            .waitFor();
        const revisedMessage = exchange.clipboard.text as string;
        assert.match(revisedMessage, /Answer: No, outside/);
        assertEqualAnswerPayload(revisedMessage, reference, "exclude");

        // Thermometer also allows an explicit manual answer without any pin.
        const thermoRef = "thermometer-manual-answer-ref";
        await openQuestion(device, createThermometerQuestion(thermoRef));
        await waitForPinState(page, "denied");
        assert.equal(await page.locator('[data-testid="hider-pin"]').count(), 0);
        await page.locator('[data-testid="hider-answer-manually"]').click();
        assert.equal(await page.locator('[data-testid="hider-suggestion"]').innerText(), "No suggestion available");
        await revealDetails(page, "hider-assistance-details");
        assert.match(
            await page.locator('[data-testid="hider-assistance-explanation"]').innerText(),
            /Hider location/
        );
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').isEnabled(), true);
        await page.locator('[data-testid="hider-answer-exclude"]').click();
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="exclude"]').waitFor();
        assert.match(await page.locator('[data-testid="hider-confirmed-answer"]').innerText(), /Colder/);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').isEnabled(), true);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
test("Hider handoff returns without a delivery claim and exposes accurate copy fallbacks", {
    timeout: 60_000,
}, async () => {
    const center = { latitude: 37.7749, longitude: -122.4194 };
    const device = await launchPage({
        url: questionLink(createRadarQuestion("radar-handoff-ref", center, 0.5)),
        geolocation: { mode: "fresh", point: center },
    });
    const { page } = device;
    try {
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        await confirmPinCandidate(page);
        await page.locator('[data-testid="hider-answer-keep"]').click();
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="keep"]').waitFor();

        assert.equal(await page.locator('[data-testid="hider-answer-handoff-status"]').innerText(), "");
        await page.locator('[data-testid="hider-answer-handoff-share"]').click();
        let exchange = await waitForExchange(
            page,
            (snapshot) => snapshot.handoff.calls.length === 1,
            "returned handoff"
        );
        await page.locator('[data-testid="hider-answer-handoff"][data-phase="idle"]').waitFor();
        assert.equal(exchange.handoff.last?.outcome, "returned");
        assert.equal(exchange.handoff.last?.data.url, null);
        const message = exchange.handoff.last?.data.text ?? "";
        assert.match(message, /Jet Lag Helper answer/);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-status"]').innerText(), "");
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-fallback"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-error"]').count(), 0);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "keep"
        );
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-copy"]').isEnabled(), true);

        // A cancelled handoff also makes no success or failure claim.
        await setHandoffMode(page, "cancel");
        await page.locator('[data-testid="hider-answer-handoff-share"]').click();
        exchange = await waitForExchange(
            page,
            (snapshot) => snapshot.handoff.calls.length === 2,
            "cancelled handoff"
        );
        await page.locator('[data-testid="hider-answer-handoff"][data-phase="idle"]').waitFor();
        assert.equal(exchange.handoff.last?.outcome, "cancelled");
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-status"]').innerText(), "");
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-fallback"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-error"]').count(), 0);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "keep"
        );

        // A known unavailable handoff explains the fallback and keeps Copy message available.
        await setHandoffMode(page, "unavailable");
        await page.locator('[data-testid="hider-answer-handoff-share"]').click();
        const unavailableFallback = page.locator('[data-testid="hider-answer-handoff-fallback"]');
        await unavailableFallback.waitFor();
        assert.equal(await unavailableFallback.getAttribute("data-reason"), "unavailable");
        assert.match(await unavailableFallback.innerText(), new RegExp(HANDOFF_UNAVAILABLE.slice(0, 28)));
        const fallbackMessage = page.locator('[data-testid="hider-answer-handoff-message"]');
        assert.equal(await fallbackMessage.textContent(), message);
        assert.equal(await fallbackMessage.getAttribute("tabindex"), "0");
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-copy"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-status"]').innerText(), "");
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "keep"
        );

        // Clipboard failure reveals the same selectable message and never claims Copied.
        await setClipboardMode(page, "fail");
        await page.locator('[data-testid="hider-answer-handoff-copy"]').click();
        await page.locator(
            '[data-testid="hider-answer-handoff-fallback"][data-reason="copy-failed"]'
        ).waitFor();
        assert.match(await unavailableFallback.innerText(), /Couldn’t copy automatically/);
        assert.match(await unavailableFallback.innerText(), /Couldn’t copy automatically\. Select the full message/);
        assert.equal(await fallbackMessage.textContent(), message);
        const copyExchange = await waitForExchange(
            page,
            (snapshot) => snapshot.clipboard.calls.length === 1,
            "failed clipboard"
        );
        assert.equal(copyExchange.clipboard.last?.outcome, "failed");
        assert.equal(copyExchange.clipboard.text, null);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-status"]').innerText(), "");
        await page.waitForFunction(() => {
            const active = document.activeElement;
            return active?.getAttribute("data-testid") === "hider-answer-handoff-message";
        });
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "keep"
        );

        // Copied appears only after a successful automatic copy, with the exact message.
        await setClipboardMode(page, "allow");
        await page.locator('[data-testid="hider-answer-handoff-copy"]').click();
        await page.locator('[data-testid="hider-answer-handoff-status"]')
            .filter({ hasText: "Copied" })
            .waitFor();
        const successExchange = await waitForExchange(
            page,
            (snapshot) => snapshot.clipboard.calls.length === 2,
            "successful clipboard"
        );
        assert.equal(successExchange.clipboard.last?.outcome, "succeeded");
        assert.equal(successExchange.clipboard.text, message);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-fallback"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-status"]').innerText(), "Copied");
        assert.equal(successExchange.handoff.calls.length, 2, "copy uses the clipboard, not a new handoff");
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "keep"
        );
        assert.equal(
            await page.locator('[data-testid="hider-answer-handoff-share"]').isEnabled(),
            true
        );
        assert.equal(
            await page.locator('[data-testid="hider-answer-handoff-copy"]').isEnabled(),
            true
        );
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
