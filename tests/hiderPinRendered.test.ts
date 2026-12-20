import assert from "node:assert/strict";
import test from "node:test";

import { HIDER_LOCATION_STORAGE_KEY } from "../src/utils/hiderLocation.ts";
import { configureGeolocation, resolveGeolocation } from "./exchangeHarness.ts";
import {
    createRadarQuestion,
    openQuestion,
    questionLink,
} from "./hiderQuestionFixtures.ts";
import {
    clearPin,
    confirmPinCandidate,
    parseCoords,
    readPinCoords,
    revealDetails,
    waitForPinState,
} from "./hiderRenderedHelpers.ts";
import { launchPage } from "./thermometerHost.ts";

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

        await page.locator('[data-testid="hider-answer-manually"]').click();
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-suggestion"]').innerText(), "No suggestion available");
        await revealDetails(page, "hider-assistance-details");
        assert.match(
            await page.locator('[data-testid="hider-assistance-explanation"]').innerText(),
            /Hider location/
        );
        await page.locator('[data-testid="hider-set-pin"]').click();
        await waitForPinState(page, "denied");

        // Manual placement works immediately while location is denied.
        await page.mouse.click(700, 470);
        await waitForPinState(page, "candidate");
        const deniedCandidate = await readPinCoords(page);
        await confirmPinCandidate(page);
        await page.locator('[data-testid="hider-pin"]').waitFor({ timeout: 4000 });
        assert.equal(await readPinCoords(page), deniedCandidate);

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
        const manualCoords = await readPinCoords(page);
        await resolveGeolocation(page, { latitude: 37.775, longitude: -122.4195 });
        await page.waitForTimeout(120);
        assert.equal(
            await readPinCoords(page),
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
        const initialCoords = await readPinCoords(page);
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
        assert.equal(await readPinCoords(page), initialCoords);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "none"
        );
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-copy"]').count(), 0);

        // New question link keeps the confirmed pin but starts with no confirmed answer.
        await openQuestion(device, createRadarQuestion("radar-pin-lifecycle-2", center, 0.05));
        await waitForPinState(page, "confirmed");
        assert.equal(await readPinCoords(page), initialCoords);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "keep"
        );
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').count(), 0);

        await page.locator('[data-testid="hider-answer-keep"]').click();
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="keep"]').waitFor();

        // Starting correction requires explicit confirmation; cancelling keeps the old point.
        await page.getByRole("button", { name: "Edit Location" }).click();
        await waitForPinState(page, "candidate");
        assert.equal(await readPinCoords(page), initialCoords);
        await page.mouse.click(720, 500);
        const rejectedCandidate = await readPinCoords(page);
        assert.notEqual(rejectedCandidate, initialCoords);
        assert.deepEqual(
            await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), HIDER_LOCATION_STORAGE_KEY),
            { longitude: -122.4194, latitude: 37.7749 },
            "a tentative correction is not saved"
        );
        await page.locator('[data-testid="hider-cancel-pin"]').click();
        await waitForPinState(page, "confirmed");
        assert.deepEqual(
            await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), HIDER_LOCATION_STORAGE_KEY),
            { longitude: -122.4194, latitude: 37.7749 },
            "cancelling keeps the old saved point"
        );
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "keep"
        );

        // Replacing the saved point needs confirmation; confirmed answer stays untouched.
        await page.getByRole("button", { name: "Edit Location" }).click();
        await waitForPinState(page, "candidate");
        await page.mouse.click(720, 500);
        const newCandidate = await readPinCoords(page);
        assert.notEqual(newCandidate, initialCoords);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "keep",
            "the confirmed old pin still drives assistance while correction is unconfirmed"
        );
        await confirmPinCandidate(page);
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
        await page.getByRole("button", { name: "Edit Answer" }).click();
        assert.match(await page.locator('[data-testid="hider-suggestion"]').innerText(), /Outside/);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "keep",
            "a pin correction never silently replaces the confirmed answer"
        );
        await page.locator('[data-testid="hider-suggestion-changed"]').waitFor();
        await page.locator('[data-testid="hider-answer-keep"]').click();
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="keep"]').waitFor();
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').isEnabled(), true);

        // Clearing removes only the private point; confirmed answer remains until rerun/revise.
        await page.locator('[data-testid="hider-change-answer"]').click();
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
        assert.deepEqual(parseCoords(await readPinCoords(page)), {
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
