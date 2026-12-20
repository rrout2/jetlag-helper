import assert from "node:assert/strict";
import test from "node:test";

import { HOSPITALS } from "../src/consts/coordinates.ts";
import { MapStatus } from "../src/consts/mapLayers.ts";
import { buildAnswerLink, buildQuestionLink, parseAnswerLink } from "../src/utils/shareLinks.ts";
import { HIDER_LOCATION_STORAGE_KEY } from "../src/utils/hiderLocation.ts";
import {
    MAP_URL,
    configureGeolocation,
    findDeployedLinks,
    readExchange,
    resolveGeolocation,
} from "./exchangeHarness.ts";
import { readPinCoords, revealDetails, waitForPinState } from "./hiderRenderedHelpers.ts";
import { launchPage } from "./thermometerHost.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };
const PIN = { latitude: 37.7752, longitude: -122.4185 };

async function waitForCanvas(page: Awaited<ReturnType<typeof launchPage>>["page"]) {
    await page.locator(".mapboxgl-canvas").waitFor();
}

test("a Radar question link prefills, confirms pin and answer separately, and shares only confirmed answers", {
    timeout: 45_000,
}, async () => {
    const radar = {
        reference: "radar-rendered-ref",
        question: {
            kind: "radar" as const,
            center: CENTER,
            radiusMiles: 0.2,
        },
    };
    const link = buildQuestionLink(radar, { baseUrl: "/jetlag-helper/" });
    const device = await launchPage({
        url: link,
        geolocation: { mode: "delayed", point: PIN },
    });
    const { page } = device;
    try {
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-question-kind"),
            "radar"
        );
        await revealDetails(page, "hider-question-details");
        assert.match(
            await page.locator('[data-testid="hider-question-details"]').innerText(),
            /Radius: 0\.2 miles/
        );
        assert.equal(
            await page.locator('[data-testid="hider-pin-status"]').getAttribute("data-pin-state"),
            "locating"
        );
        assert.equal(await page.locator('[data-testid="hider-confirm-pin"]').isDisabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-copy"]').count(), 0);
        assert.equal(await page.locator('[data-testid="hider-confirm-answer"]').count(), 0);

        await resolveGeolocation(page, PIN);
        await page.locator('[data-testid="hider-pin-status"][data-pin-state="candidate"]').waitFor();
        assert.equal(await page.locator('[data-testid="hider-confirm-pin"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-pin"]').count(), 0);
        await page.locator('[data-testid="hider-confirm-pin"]').click();
        await page.locator('[data-testid="hider-pin-status"][data-pin-state="confirmed"]').waitFor();
        await page.locator('[data-testid="hider-pin"]').waitFor({ timeout: 4000 });
        assert.match(
            await page.locator('[data-testid="hider-suggestion"]').innerText(),
            /Inside/
        );
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-suggested-answer"),
            "keep"
        );
        const widePanel = await page.locator('[data-panel-view="hider"]').boundingBox();
        assert.ok(widePanel && widePanel.x + widePanel.width < 400, "wide panel leaves the map usable");
        assert.deepEqual(
            await page.evaluate(() =>
                Object.keys(localStorage)
                    .filter((key) => key.startsWith("jetlag-helper"))
                    .sort()
            ),
            [HIDER_LOCATION_STORAGE_KEY],
            "Hider question route writes only the private pin, not Seeker state"
        );

        // Light and dark basemaps use the existing tokens without saving Seeker preferences.
        await page.locator('[data-testid="hider-map-style"]').click();
        await page.waitForFunction(() =>
            document.querySelector('[data-testid="hider-question-view"]')?.getAttribute("data-map-style") === "dark"
        );
        await page.locator('[data-testid="hider-map-style"]').click();
        await page.waitForFunction(() =>
            document.querySelector('[data-testid="hider-question-view"]')?.getAttribute("data-map-style") === "light"
        );
        assert.equal(
            await page.evaluate(() => localStorage.getItem("jetlag-helper-preferences")),
            null
        );

        // Selecting advances to confirmation without confirming or enabling share.
        await page.locator('[data-testid="hider-answer-exclude"]').click();
        assert.equal(
            await page.locator('[data-testid="hider-question-panel"]').getAttribute("data-hider-step"),
            "confirm"
        );
        assert.match(
            await page.locator('[data-testid="hider-confirmed-answer"]').innerText(),
            /Outside/
        );
        assert.equal(
            await page.locator('[data-testid="hider-confirmed-answer"]').getAttribute("data-confirmed"),
            "none"
        );
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').count(), 0);
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="exclude"]').waitFor();
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').isEnabled(), true);

        await page.locator('[data-testid="hider-answer-handoff-copy"]').click();
        await page.locator('[data-testid="hider-answer-handoff-status"]').filter({ hasText: "Copied" }).waitFor();
        const copied = await readExchange(page);
        assert.ok(copied.clipboard.text);
        const message = copied.clipboard.text as string;
        assert.match(message, /Answer: No, outside/);
        assert.equal(message.includes(String(PIN.latitude)), false, "Hider pin latitude stays private");
        assert.equal(message.includes(String(PIN.longitude)), false, "Hider pin longitude stays private");
        const answerLink = findDeployedLinks(message)[0];
        assert.ok(answerLink);
        const parsed = parseAnswerLink(answerLink);
        assert.ok(parsed.ok);
        if (!parsed.ok) return;
        assert.equal(parsed.link.reference, radar.reference);
        assert.equal(parsed.link.answer, "exclude");
        const payload = JSON.parse(
            new TextDecoder().decode(
                Uint8Array.from(
                    atob(answerLink.split("#answer=")[1].replace(/-/g, "+").replace(/_/g, "/")),
                    (character) => character.charCodeAt(0)
                )
            )
        ) as Record<string, unknown>;
        assert.deepEqual(Object.keys(payload).sort(), ["answer", "reference", "version"]);

        // Changing the answer returns to the answer step and invalidates approval until confirmed again.
        await page.locator('[data-testid="hider-change-answer"]').click();
        await page.locator('[data-testid="hider-answer-keep"]').click();
        assert.equal(
            await page.locator('[data-testid="hider-confirmed-answer"]').getAttribute("data-confirmed"),
            "none"
        );
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').count(), 0);
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="keep"]').waitFor();

        // Correcting the pin from inside to outside never replaces the confirmed answer.
        await page.getByRole("button", { name: "Edit Location" }).click();
        await page.mouse.click(700, 420);
        await page.locator('[data-testid="hider-pin-status"][data-pin-state="candidate"]').waitFor();
        await page.locator('[data-testid="hider-confirm-pin"]').click();
        await waitForPinState(page, "confirmed");
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "keep"
        );
        assert.match(
            await page.locator('[data-testid="hider-confirmed-answer"]').innerText(),
            /Confirmed answer: Inside/
        );
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').isEnabled(), true);

        // The confirmed pin survives a new question link; answer approval does not.
        const second = buildQuestionLink({
            reference: "radar-rendered-ref-2",
            question: radar.question,
        }, { baseUrl: "/jetlag-helper/" });
        await page.goto(new URL(second, MAP_URL).href);
        await waitForCanvas(page);
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        assert.equal(
            await page.locator('[data-testid="hider-pin-status"]').getAttribute("data-pin-state"),
            "confirmed"
        );
        await page.locator('[data-testid="hider-pin"]').waitFor({ timeout: 4000 });
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "none"
        );
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-share"]').count(), 0);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("Matching unknown revision opens manual answering with features and labels", {
    timeout: 45_000,
}, async () => {
    const hospital = HOSPITALS[0];
    const question = {
        reference: "matching-rendered-ref",
        question: {
            kind: "matching" as const,
            category: MapStatus.HOSPITALS,
            selection: {
                type: "landmark" as const,
                id: `landmark:${MapStatus.HOSPITALS}:${hospital.longitude}:${hospital.latitude}`,
                name: hospital.name ?? "Hospital",
            },
            revision: null,
        },
    };
    const link = buildQuestionLink(question, { baseUrl: "/jetlag-helper/" });
    const device = await launchPage({
        url: link,
        geolocation: { mode: "fresh", point: { latitude: hospital.latitude, longitude: hospital.longitude } },
    });
    const { page } = device;
    try {
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-question-kind"),
            "matching"
        );
        await revealDetails(page, "hider-question-details");
        assert.match(
            await page.locator('[data-testid="hider-question-details"]').innerText(),
            /Category: Hospitals/
        );
        await page.locator('[data-testid="hider-pin-status"][data-pin-state="candidate"]').waitFor();
        await page.locator('[data-testid="hider-confirm-pin"]').click();
        await page.locator('[data-testid="hider-pin-status"][data-pin-state="confirmed"]').waitFor();
        await page.locator('[data-testid="hider-suggestion"]').filter({ hasText: "No suggestion available" }).waitFor();
        await revealDetails(page, "hider-assistance-details");
        assert.match(
            await page.locator('[data-testid="hider-assistance-explanation"]').innerText(),
            /revision/i
        );
        assert.equal(
            await page.locator('[data-testid="hider-matching-selection-name"]').innerText(),
            hospital.name
        );
        await page.locator('[data-testid="hider-landmark-marker"]').first().waitFor({ timeout: 4000 });
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').isEnabled(), true);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("Thermometer question link shows endpoints and manual answers without a pin", {
    timeout: 45_000,
}, async () => {
    const question = {
        reference: "thermometer-rendered-ref",
        question: {
            kind: "thermometer" as const,
            start: { latitude: 37.7749, longitude: -122.43 },
            finish: { latitude: 37.78, longitude: -122.4 },
        },
    };
    const link = buildQuestionLink(question, { baseUrl: "/jetlag-helper/" });
    const device = await launchPage({
        url: link,
        geolocation: { mode: "denied" },
    });
    const { page } = device;
    try {
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-question-kind"),
            "thermometer"
        );
        await revealDetails(page, "hider-question-details");
        assert.match(
            await page.locator('[data-testid="hider-question-details"]').innerText(),
            /Start: 37\.77490, -122\.43000/
        );
        await page.locator('[data-testid="hider-thermometer-start"]').waitFor({ timeout: 4000 });
        await page.locator('[data-testid="hider-thermometer-finish"]').waitFor({ timeout: 4000 });
        await page.locator('[data-testid="hider-answer-manually"]').click();
        assert.equal(await page.locator('[data-testid="hider-suggestion"]').innerText(), "No suggestion available");
        assert.equal(await page.locator('[data-testid="hider-answer-keep"]').isEnabled(), true);
        assert.equal(await page.locator('[data-testid="hider-answer-exclude"]').isEnabled(), true);
        await page.locator('[data-testid="hider-answer-exclude"]').click();
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="exclude"]').waitFor();
        assert.match(await page.locator('[data-testid="hider-confirmed-answer"]').innerText(), /Colder/);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("an unreadable question route shows the Hider error without mounting the Seeker app", {
    timeout: 45_000,
}, async () => {
    const device = await launchPage({
        url: new URL("#question=broken-payload", MAP_URL),
        waitForCanvas: false,
    });
    const { page } = device;
    try {
        const answerLink = buildAnswerLink(
            { reference: "answer-route-probe", answer: "keep" },
            { baseUrl: "/jetlag-helper/" }
        );
        await page.locator('[data-testid="hider-invalid-link"]').waitFor();
        assert.match(
            await page.locator('[data-testid="hider-invalid-link"]').innerText(),
            /This question link couldn’t be opened/
        );
        assert.match(
            await page.locator('[data-testid="hider-invalid-link"]').innerText(),
            /text conversation[\s\S]*resend the link/
        );
        assert.equal(await page.locator(".mapboxgl-canvas").count(), 0);
        assert.equal(await page.locator('[data-testid="nav-bar"]').count(), 0);
        assert.equal(
            await page.evaluate(() => localStorage.getItem("jetlag-helper-state")),
            null
        );

        // Answer links remain the existing app's route.
        await page.goto(new URL(answerLink, MAP_URL).href);
        await waitForCanvas(page);
        assert.equal(await page.locator('[data-testid="nav-bar"]').count(), 1);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("a phone placement crosshair confirms a manual pin while pending and ignores a late fix", {
    timeout: 45_000,
}, async () => {
    const radar = {
        reference: "radar-phone-ref",
        question: {
            kind: "radar" as const,
            center: CENTER,
            radiusMiles: 2,
        },
    };
    const link = buildQuestionLink(radar, { baseUrl: "/jetlag-helper/" });
    const device = await launchPage({
        url: link,
        viewport: { width: 390, height: 844 },
        geolocation: { mode: "delayed", point: PIN },
    });
    const { page } = device;
    try {
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        await page.locator('[data-testid="hider-crosshair"]').waitFor();
        await page.locator('[data-testid="hider-confirm-pin"]').waitFor();
        const panel = await page.locator('[data-panel-view="hider"]').boundingBox();
        assert.ok(panel, "phone panel is rendered");
        assert.ok(panel.y > 120, "phone panel keeps usable map space above it");
        assert.ok(panel.y + panel.height <= 844, "phone panel fits the viewport");
        assert.equal(
            await page.locator('[data-panel-view="hider"]').getAttribute("data-variant"),
            "hider"
        );
        assert.equal(
            await page.locator('[data-testid="hider-pin-status"]').count(),
            0,
            "placement bar replaces the panel body on phones"
        );

        await page.locator('[data-testid="hider-confirm-pin"]').click();
        await page.locator('[data-testid="hider-pin-status"][data-pin-state="confirmed"]').waitFor();
        await page.locator('[data-testid="hider-crosshair"]').waitFor({ state: "detached" });
        const confirmed = await readPinCoords(page);

        // A late GPS fix must not replace the manually confirmed pin.
        await resolveGeolocation(page, PIN);
        await page.waitForTimeout(150);
        assert.equal(await readPinCoords(page), confirmed);
        assert.equal(
            await page.locator('[data-testid="hider-pin-status"]').getAttribute("data-pin-state"),
            "confirmed"
        );

        // Clearing removes the saved point; the next question offers a fresh default.
        await page.locator('[data-testid="hider-clear-pin"]').click();
        await page.locator('[data-testid="hider-pin-status"][data-pin-state="none"]').waitFor();
        const setPinBox = await page.locator('[data-testid="hider-set-pin"]').boundingBox();
        assert.ok(
            setPinBox && setPinBox.width >= 44 && setPinBox.height >= 44,
            "set pin meets the phone touch target"
        );
        assert.equal(
            await page.evaluate((key) => localStorage.getItem(key), HIDER_LOCATION_STORAGE_KEY),
            null
        );
        await configureGeolocation(page, { mode: "fresh", point: PIN });
        const second = buildQuestionLink({
            reference: "radar-phone-ref-2",
            question: radar.question,
        }, { baseUrl: "/jetlag-helper/" });
        await page.goto(new URL(second, MAP_URL).href);
        await waitForCanvas(page);
        await page.locator('[data-testid="hider-pin-status"][data-pin-state="candidate"]').waitFor();
        const adjustPinBox = await page.locator('[data-testid="hider-adjust-pin"]').boundingBox();
        assert.ok(
            adjustPinBox && adjustPinBox.width >= 44 && adjustPinBox.height >= 44,
            "adjust pin meets the phone touch target"
        );
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
