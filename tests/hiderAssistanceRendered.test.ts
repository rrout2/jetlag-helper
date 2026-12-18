import assert from "node:assert/strict";
import test from "node:test";

import { AQUARIUMS, HOSPITALS } from "../src/consts/coordinates.ts";
import { MapStatus } from "../src/consts/mapLayers.ts";
import { HIDER_LOCATION_STORAGE_KEY } from "../src/utils/hiderLocation.ts";
import { HANDOFF_UNAVAILABLE } from "../src/utils/textHandoff.ts";
import {
    MAP_URL,
    configureGeolocation,
    readExchange,
    resolveGeolocation,
    setClipboardMode,
    setHandoffMode,
} from "./exchangeHarness.ts";
import {
    AQUARIUM_REVISION,
    CHINESE_HOSPITAL,
    CHINESE_HOSPITAL_PIN,
    DISTRICT_FEATURES,
    DISTRICT_OUTSIDE,
    DISTRICT_PIN_ONE,
    DISTRICT_PIN_TWO,
    DISTRICT_REVISION,
    DISTRICT_SHARED_EDGE,
    HOSPITAL_REVISION,
    OTHER_HOSPITAL,
    TIE_POINT,
    assertAnswerPayload,
    assertNoPrivateText,
    clearPin,
    confirmPinCandidate,
    createRadarQuestion,
    createThermometerQuestion,
    districtMatchingQuestion,
    landmarkMatchingQuestion,
    makeDistrictFeatureCollection,
    openQuestion,
    placeFreshDevicePin,
    questionLink,
    waitForExchange,
    waitForPinState,
} from "./hider22Fixtures.ts";
import { launchPage } from "./thermometerHost.ts";

function parseCoords(text: string): { latitude: number; longitude: number } {
    const [latitude, longitude] = text.split(",").map((value) => Number(value.trim()));
    assert.ok(Number.isFinite(latitude) && Number.isFinite(longitude), text);
    return { latitude, longitude };
}

async function confirmAndCaptureMessage(
    page: Awaited<ReturnType<typeof launchPage>>["page"],
    answer: "keep" | "exclude",
    reference: string
): Promise<string> {
    await page.locator(`[data-testid="hider-answer-${answer}"]`).click();
    await page.locator('[data-testid="hider-confirm-answer"]').click();
    await page.locator(
        `[data-testid="hider-confirmed-answer"][data-confirmed="${answer}"]`
    ).waitFor();
    const before = await readExchange(page);
    await page.locator('[data-testid="hider-answer-handoff-share"]').click();
    const shared = await waitForExchange(
        page,
        (snapshot) => snapshot.handoff.calls.length === before.handoff.calls.length + 1,
        "handoff share"
    );
    await page.locator('[data-testid="hider-answer-handoff"][data-phase="idle"]').waitFor();
    assert.equal(shared.handoff.last?.outcome, "returned");
    const message = shared.handoff.last?.data.text ?? "";
    assert.ok(message.length > 0);
    assert.equal(shared.handoff.last?.data.url, null);

    await page.locator('[data-testid="hider-answer-handoff-copy"]').click();
    const copied = await waitForExchange(
        page,
        (snapshot) => snapshot.clipboard.calls.length === before.clipboard.calls.length + 1,
        "clipboard copy"
    );
    await page.locator('[data-testid="hider-answer-handoff-status"]')
        .filter({ hasText: "Copied" })
        .waitFor();
    assert.equal(copied.clipboard.text, message, "copied text equals handoff text");
    assertEqualAnswerPayload(message, reference, answer);
    return message;
}

function assertEqualAnswerPayload(
    message: string,
    reference: string,
    answer: "keep" | "exclude"
): void {
    assert.deepEqual(assertAnswerPayload(message, { reference, answer }), {
        version: 1,
        reference,
        answer,
    });
}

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
        await page.locator('[data-testid="hider-correct-pin"]').click();
        await page.locator('[data-testid="hider-pin-status"][data-pin-state="candidate"]').waitFor();
        const centerMarker = page.locator('[data-testid="hider-radar-center"]');
        await centerMarker.waitFor({ timeout: 4000 });
        const centerBox = await centerMarker.boundingBox();
        assert.ok(centerBox, "Radar center marker has a screen position");
        await page.mouse.click(
            centerBox.x + centerBox.width / 2,
            centerBox.y + centerBox.height / 2
        );
        const candidateCoords = await page.locator('[data-testid="hider-pin-coords"]').innerText();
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

test("denied or unavailable fixes allow manual placement and a late fix cannot replace a manual candidate", {
    timeout: 60_000,
}, async () => {
    const center = { latitude: 37.7749, longitude: -122.4194 };
    const device = await launchPage({
        url: questionLink(createRadarQuestion("radar-manual-late-ref", center, 0.2)),
        geolocation: { mode: "denied" },
    });
    const { page } = device;
    try {
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        await waitForPinState(page, "denied");
        assert.match(
            await page.locator('[data-testid="hider-pin-status"]').innerText(),
            /Location access is off[\s\S]*Place the pin manually/
        );
        assert.equal(await page.locator('[data-testid="hider-confirm-pin"]').isDisabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-suggestion"]').innerText(), "No suggestion available");
        assert.match(
            await page.locator('[data-testid="hider-assistance-explanation"]').innerText(),
            /Hider location/
        );

        // Manual placement works immediately while location is denied.
        await page.mouse.click(700, 470);
        await waitForPinState(page, "candidate");
        const deniedCandidate = await page.locator('[data-testid="hider-pin-coords"]').innerText();
        await confirmPinCandidate(page);
        await page.locator('[data-testid="hider-pin"]').waitFor({ timeout: 4000 });
        assert.equal(await page.locator('[data-testid="hider-pin-coords"]').innerText(), deniedCandidate);

        // Unavailable location also keeps the manual path available.
        await clearPin(page);
        await configureGeolocation(page, { mode: "fresh", point: null });
        await page.locator('[data-testid="hider-set-pin"]').click();
        await waitForPinState(page, "unavailable");
        assert.match(
            await page.locator('[data-testid="hider-pin-status"]').innerText(),
            /Location is unavailable[\s\S]*Place the pin manually/
        );
        assert.equal(await page.locator('[data-testid="hider-confirm-pin"]').isDisabled(), true);
        await page.mouse.click(700, 470);
        await waitForPinState(page, "candidate");

        // Pending fix: place manually, then deliver a near-center late fix.
        await page.locator('[data-testid="hider-cancel-pin"]').click();
        await waitForPinState(page, "none");
        await configureGeolocation(page, {
            mode: "delayed",
            point: { latitude: 37.775, longitude: -122.4195 },
        });
        await openQuestion(device, createRadarQuestion("radar-manual-late-ref-2", center, 0.2));
        await waitForPinState(page, "locating");
        assert.match(
            await page.locator('[data-testid="hider-pin-status"]').innerText(),
            /Finding your location/
        );
        assert.equal(await page.locator('[data-testid="hider-confirm-pin"]').isDisabled(), true);

        await page.mouse.click(710, 500);
        await waitForPinState(page, "candidate");
        const manualCoords = await page.locator('[data-testid="hider-pin-coords"]').innerText();
        await resolveGeolocation(page, { latitude: 37.775, longitude: -122.4195 });
        await page.waitForTimeout(120);
        assert.equal(
            await page.locator('[data-testid="hider-pin-coords"]').innerText(),
            manualCoords,
            "the late device fix does not replace the manual candidate"
        );
        assert.equal(
            await page.locator('[data-testid="hider-pin-status"]').getAttribute("data-pin-state"),
            "candidate",
            "the manual candidate still needs explicit confirmation"
        );
        assert.equal(await page.locator('[data-testid="hider-pin"]').count(), 0);

        await confirmPinCandidate(page);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "exclude",
            "assistance uses the confirmed manual point, not the late near-center fix"
        );
        assert.match(await page.locator('[data-testid="hider-suggestion"]').innerText(), /Outside/);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "none",
            "confirming a pin never confirms an answer"
        );

        assert.deepEqual(
            await page.evaluate(() =>
                Object.keys(localStorage)
                    .filter((key) => key.startsWith("jetlag-helper"))
                    .sort()
            ),
            [HIDER_LOCATION_STORAGE_KEY],
            "Hider route stores only the private pin and no Seeker state"
        );
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("a confirmed pin survives reload and new links, correction needs confirmation, and clearing offers a fresh candidate", {
    timeout: 60_000,
}, async () => {
    const center = { latitude: 37.7749, longitude: -122.4194 };
    const first = createRadarQuestion("radar-pin-lifecycle-1", center, 0.05);
    const device = await launchPage({
        url: questionLink(first),
        geolocation: { mode: "fresh", point: center },
    });
    const { page } = device;
    try {
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        await waitForPinState(page, "candidate");
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "none"
        );
        await confirmPinCandidate(page);
        await page.locator('[data-testid="hider-pin"]').waitFor({ timeout: 4000 });
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "keep"
        );
        const initialCoords = await page.locator('[data-testid="hider-pin-coords"]').innerText();
        assert.deepEqual(parseCoords(initialCoords), {
            latitude: 37.7749,
            longitude: -122.4194,
        });

        await page.locator('[data-testid="hider-answer-keep"]').click();
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="keep"]').waitFor();
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').isEnabled(), true);
        assert.deepEqual(
            await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), HIDER_LOCATION_STORAGE_KEY),
            { longitude: -122.4194, latitude: 37.7749 }
        );
        assert.deepEqual(
            await page.evaluate(() =>
                Object.keys(localStorage)
                    .filter((key) => key.startsWith("jetlag-helper"))
                    .sort()
            ),
            [HIDER_LOCATION_STORAGE_KEY]
        );

        // Reload: the pin persists, while answer approval is scoped to the open question.
        await page.reload();
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        await waitForPinState(page, "confirmed");
        await page.locator('[data-testid="hider-pin"]').waitFor({ timeout: 4000 });
        assert.equal(await page.locator('[data-testid="hider-pin-coords"]').innerText(), initialCoords);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "none"
        );
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').isDisabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-copy"]').isDisabled(), true);

        // New question link keeps the confirmed pin but starts with no confirmed answer.
        await openQuestion(device, createRadarQuestion("radar-pin-lifecycle-2", center, 0.05));
        await waitForPinState(page, "confirmed");
        assert.equal(await page.locator('[data-testid="hider-pin-coords"]').innerText(), initialCoords);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "keep"
        );
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').isDisabled(), true);

        await page.locator('[data-testid="hider-answer-keep"]').click();
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="keep"]').waitFor();

        // Starting correction requires explicit confirmation; cancelling keeps the old point.
        await page.locator('[data-testid="hider-correct-pin"]').click();
        await waitForPinState(page, "candidate");
        assert.equal(await page.locator('[data-testid="hider-pin-coords"]').innerText(), initialCoords);
        await page.mouse.click(720, 500);
        const rejectedCandidate = await page.locator('[data-testid="hider-pin-coords"]').innerText();
        assert.notEqual(rejectedCandidate, initialCoords);
        assert.deepEqual(
            await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), HIDER_LOCATION_STORAGE_KEY),
            { longitude: -122.4194, latitude: 37.7749 },
            "a tentative correction is not saved"
        );
        await page.locator('[data-testid="hider-cancel-pin"]').click();
        await waitForPinState(page, "confirmed");
        assert.equal(await page.locator('[data-testid="hider-pin-coords"]').innerText(), initialCoords);

        // Replacing the saved point needs confirmation; confirmed answer stays untouched.
        await page.locator('[data-testid="hider-correct-pin"]').click();
        await waitForPinState(page, "candidate");
        await page.mouse.click(720, 500);
        const newCandidate = await page.locator('[data-testid="hider-pin-coords"]').innerText();
        assert.notEqual(newCandidate, initialCoords);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "keep",
            "the confirmed old pin still drives assistance while correction is unconfirmed"
        );
        await confirmPinCandidate(page);
        assert.equal(await page.locator('[data-testid="hider-pin-coords"]').innerText(), newCandidate);
        const savedCorrection = await page.evaluate(
            (key) => JSON.parse(localStorage.getItem(key) ?? "null") as {
                longitude: number;
                latitude: number;
            },
            HIDER_LOCATION_STORAGE_KEY
        );
        assert.equal(
            `${savedCorrection.latitude.toFixed(5)}, ${savedCorrection.longitude.toFixed(5)}`,
            newCandidate
        );
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "exclude",
            "confirming the corrected pin recalculates the suggestion"
        );
        assert.match(await page.locator('[data-testid="hider-suggestion"]').innerText(), /Outside/);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "keep",
            "a pin correction never silently replaces the confirmed answer"
        );
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').isEnabled(), true);
        await page.locator('[data-testid="hider-suggestion-changed"]').waitFor();

        // Clearing removes only the private point; confirmed answer remains until rerun/revise.
        await clearPin(page);
        await page.locator('[data-testid="hider-pin"]').waitFor({ state: "detached" });
        assert.equal(
            await page.evaluate((key) => localStorage.getItem(key), HIDER_LOCATION_STORAGE_KEY),
            null
        );
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "keep"
        );
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "none"
        );

        // The next question offers a fresh device candidate without auto-confirming it.
        await configureGeolocation(page, {
            mode: "fresh",
            point: { latitude: 37.75, longitude: -122.40 },
        });
        await openQuestion(device, createRadarQuestion("radar-pin-lifecycle-3", center, 0.05));
        await waitForPinState(page, "candidate");
        assert.equal(await page.locator('[data-testid="hider-pin"]').count(), 0);
        assert.deepEqual(parseCoords(await page.locator('[data-testid="hider-pin-coords"]').innerText()), {
            latitude: 37.75,
            longitude: -122.4,
        });
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "none"
        );
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "none",
            "an unconfirmed fresh candidate does not drive assistance"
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
        assert.equal(await page.locator('[data-testid="hider-suggestion"]').innerText(), "No suggestion available");
        assert.match(
            await page.locator('[data-testid="hider-assistance-explanation"]').innerText(),
            /Hider location/
        );
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-confirm-answer"]').isDisabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').isDisabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-copy"]').isDisabled(), true);
        assert.equal(await page.locator('[data-testid="hider-share-hint"]').count(), 1);

        // Selecting overrides an unavailable suggestion without confirming it.
        await page.locator('[data-testid="hider-answer-keep"]').click();
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').getAttribute("aria-pressed"), "true");
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "none"
        );
        assert.equal(await page.locator('[data-testid="hider-confirm-answer"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').isDisabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-copy"]').isDisabled(), true);
        let exchange = await readExchange(page);
        assert.equal(exchange.handoff.calls.length, 0);
        assert.equal(exchange.clipboard.calls.length, 0, "an unconfirmed choice never reaches handoff or clipboard");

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
        await page.locator('[data-testid="hider-answer-exclude"]').click();
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "none"
        );
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').isDisabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-copy"]').isDisabled(), true);
        assert.equal(await page.locator('[data-testid="hider-share-hint"]').count(), 1);
        await page.waitForFunction(() => {
            const status = document.querySelector('[data-testid="hider-answer-handoff-status"]');
            return status?.textContent === "";
        });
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
        assert.equal(await page.locator('[data-testid="hider-suggestion"]').innerText(), "No suggestion available");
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
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').isDisabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-copy"]').isDisabled(), true);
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
        await page.locator('[data-testid="hider-suggestion"]').filter({ hasText: "No suggestion available" }).waitFor();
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
