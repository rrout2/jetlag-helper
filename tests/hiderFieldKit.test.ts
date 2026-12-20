import assert from "node:assert/strict";
import test from "node:test";

import { HIDER_LOCATION_STORAGE_KEY } from "../src/utils/hiderLocation.ts";
import {
    HANDOFF_COPY_FAILED,
    HANDOFF_UNAVAILABLE,
} from "../src/utils/textHandoff.ts";
import {
    DEPLOYED_BASE_PATH,
    MAP_URL,
    findDeployedLinks,
    readExchange,
    resolveGeolocation,
} from "./exchangeHarness.ts";
import {
    CHINESE_HOSPITAL,
    CHINESE_HOSPITAL_PIN,
    landmarkMatchingQuestion,
    questionLink,
} from "./hiderQuestionFixtures.ts";
import {
    confirmPinCandidate,
    readPinCoords,
    revealDetails,
    waitForExchange,
    waitForPinState,
} from "./hiderRenderedHelpers.ts";
import { launchPage } from "./thermometerHost.ts";

const LONG_NAME =
    "San Francisco General Hospital and Trauma Center — Extremely Long Community Health Campus Name That Keeps Wrapping Across Narrow Phone Panels";
const LONG_REFERENCE = `hider-fieldkit-${"r".repeat(90)}`;

async function assertPinTouchTargets(
    page: Awaited<ReturnType<typeof launchPage>>["page"],
    testIds: readonly string[]
): Promise<void> {
    for (const testId of testIds) {
        const box = await page.locator(`[data-testid="${testId}"]`).boundingBox();
        assert.ok(box, `${testId} has bounds`);
        assert.ok(
            box.width >= 44 && box.height >= 44,
            `${testId} meets the 44px pin action target (got ${box.width}x${box.height})`
        );
    }
}

async function tabToTestId(
    page: Awaited<ReturnType<typeof launchPage>>["page"],
    testIds: readonly string[]
): Promise<string> {
    await page.evaluate(() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement) active.blur();
    });
    for (let index = 0; index < 120; index++) {
        await page.keyboard.press("Tab");
        const active = await page.evaluate(() =>
            document.activeElement?.getAttribute("data-testid") ?? null
        );
        if (active && testIds.includes(active)) return active;
    }
    assert.fail(`Tab never reached ${testIds.join(", ")}.`);
}

test("phone question view keeps map space while placing, wraps long details and fallback link, and supports keyboard and map styles", {
    timeout: 90_000,
}, async () => {
    const question = landmarkMatchingQuestion(LONG_REFERENCE, {
        landmark: CHINESE_HOSPITAL,
        name: LONG_NAME,
        revision: null,
    });
    const device = await launchPage({
        url: questionLink(question),
        viewport: { width: 390, height: 844 },
        geolocation: { mode: "delayed", point: CHINESE_HOSPITAL_PIN },
        handoff: "unavailable",
        clipboard: "allow",
    });
    const { page } = device;
    try {
        await page.locator(
            `[data-testid="hider-question-view"][data-reference="${LONG_REFERENCE}"]`
        ).waitFor();
        await page.locator('[data-testid="hider-crosshair"]').waitFor();
        await page.locator('[data-testid="hider-confirm-pin"]').waitFor();
        assert.equal(
            await page.locator('[data-panel-view="hider"]').getAttribute("data-placing"),
            "true"
        );
        assert.equal(
            await page.locator('[data-testid="hider-pin-status"]').count(),
            0,
            "phone placement bar replaces the panel body while locating"
        );

        // Map space stays usable above the phone placement bar.
        const panel = await page.locator('[data-panel-view="hider"]').boundingBox();
        const canvas = await page.locator(".mapboxgl-canvas").boundingBox();
        assert.ok(panel && canvas, "panel and map canvas have bounds");
        assert.ok(panel.y > 120, "placement panel leaves the map above it");
        assert.ok(panel.y + panel.height <= 844, "placement panel fits the viewport");
        assert.ok(canvas.height > 300, "map remains visible during placement");
        assert.equal(
            await page.getByRole("button", { name: "Close question panel" }).count(),
            1
        );
        const closeBox = await page.getByRole("button", { name: "Close question panel" }).boundingBox();
        assert.ok(closeBox && closeBox.width >= 44 && closeBox.height >= 44);
        await assertPinTouchTargets(page, ["hider-confirm-pin", "hider-cancel-pin"]);

        // Keyboard reaches a placement action with visible focus and activates it.
        const focused = await tabToTestId(page, ["hider-confirm-pin", "hider-cancel-pin"]);
        if (focused !== "hider-confirm-pin") {
            await page.keyboard.press("Shift+Tab");
        }
        assert.equal(
            await page.evaluate(() => document.activeElement?.getAttribute("data-testid")),
            "hider-confirm-pin"
        );
        const focusStyle = await page.evaluate(() => {
            const active = document.activeElement;
            if (!(active instanceof HTMLElement)) return null;
            const style = getComputedStyle(active);
            return { style: style.outlineStyle, width: style.outlineWidth };
        });
        assert.ok(focusStyle && focusStyle.style !== "none" && focusStyle.width !== "0px");
        await page.keyboard.press("Enter");
        await waitForPinState(page, "confirmed");
        await page.locator('[data-testid="hider-crosshair"]').waitFor({ state: "detached" });
        await assertPinTouchTargets(page, ["hider-correct-pin", "hider-clear-pin"]);
        const confirmedCoords = await readPinCoords(page);
        await resolveGeolocation(page, CHINESE_HOSPITAL_PIN);
        await page.waitForTimeout(120);
        assert.equal(
            await readPinCoords(page),
            confirmedCoords,
            "a late fix never replaces the manually confirmed pin"
        );

        // Long question details stay collapsed and wrap inside the phone panel.
        await page.locator('[data-testid="hider-question-details"]').waitFor();
        await revealDetails(page, "hider-question-details");
        assert.match(
            await page.locator('[data-testid="hider-question-details"]').innerText(),
            new RegExp("Extremely Long Community Health Campus Name")
        );
        assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
            true,
            "long details do not create horizontal page overflow"
        );
        const bodyPanel = await page.locator('[data-panel-view="hider"]').boundingBox();
        assert.ok(bodyPanel && bodyPanel.x >= 0 && bodyPanel.x + bodyPanel.width <= 390);

        // Dark and light basemaps both keep the panel and text usable without Seeker preferences.
        assert.equal(await page.locator('[data-testid="hider-question-view"]').getAttribute("data-map-style"), "streets");
        await page.locator('[data-testid="hider-map-style"]').click();
        await page.waitForFunction(() =>
            document.querySelector('[data-testid="hider-question-view"]')?.getAttribute("data-map-style") === "dark"
        );
        assert.equal(await page.locator('[data-testid="hider-question-details"]').isVisible(), true);
        await page.locator('[data-testid="hider-map-style"]').click();
        await page.waitForFunction(() =>
            document.querySelector('[data-testid="hider-question-view"]')?.getAttribute("data-map-style") === "light"
        );
        assert.equal(await page.locator('[data-testid="hider-question-details"]').isVisible(), true);
        assert.equal(
            await page.evaluate(() => localStorage.getItem("jetlag-helper-preferences")),
            null
        );
        assert.deepEqual(
            await page.evaluate(() =>
                Object.keys(localStorage)
                    .filter((key) => key.startsWith("jetlag-helper"))
                    .sort()
            ),
            [HIDER_LOCATION_STORAGE_KEY]
        );

        // Confirm an answer, then use the unavailable handoff fallback with a wrapped link.
        await page.locator('[data-testid="hider-answer-keep"]').click();
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="keep"]').waitFor();
        await page.locator('[data-testid="hider-answer-handoff-share"]').scrollIntoViewIfNeeded();
        await page.locator('[data-testid="hider-answer-handoff-share"]').click();
        const fallback = page.locator('[data-testid="hider-answer-handoff-fallback"]');
        await fallback.waitFor();
        assert.equal(await fallback.getAttribute("data-reason"), "unavailable");
        assert.match(await fallback.innerText(), new RegExp(HANDOFF_UNAVAILABLE.slice(0, 28)));
        const message = page.locator('[data-testid="hider-answer-handoff-message"]');
        assert.equal(await message.getAttribute("tabindex"), "0");
        const messageText = await message.textContent();
        assert.ok(messageText);
        assert.match(messageText, /Selected landmark: San Francisco General Hospital and Trauma Center/);
        assert.equal(messageText.includes("Extremely Long Community Health Campus Name"), true);
        const links = findDeployedLinks(messageText);
        assert.equal(links.length, 1);
        assert.equal(
            links[0].startsWith(`${MAP_URL.origin}${DEPLOYED_BASE_PATH}#answer=`),
            true,
            "Hider fallback reply uses an absolute deployed-base link"
        );
        const messageBox = await message.boundingBox();
        assert.ok(messageBox, "selectable fallback message has bounds");
        assert.ok(messageBox.x >= 0 && messageBox.x + messageBox.width <= 390);
        assert.equal(
            await page.evaluate(() => {
                const pre = document.querySelector('[data-testid="hider-answer-handoff-message"]');
                return pre instanceof HTMLElement && pre.scrollWidth <= pre.clientWidth + 1;
            }),
            true,
            "wrapped link stays inside the selectable message"
        );
        await page.waitForFunction(() => {
            return document.activeElement?.getAttribute("data-testid") === "hider-answer-handoff-message";
        });
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "keep"
        );
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-copy"]').isEnabled(), true);

        await page.locator('[data-testid="hider-answer-handoff-copy"]').click();
        await page.locator('[data-testid="hider-answer-handoff-status"]')
            .filter({ hasText: "Copied" })
            .waitFor();
        let exchange = await waitForExchange(
            page,
            (snapshot) => snapshot.clipboard.calls.length === 1,
            "phone copy"
        );
        assert.equal(exchange.clipboard.text, messageText);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "keep"
        );

        // Closing and reopening the Hider panel uses its accessible name and preserves state.
        await page.getByRole("button", { name: "Close question panel" }).click();
        await page.locator('[data-panel-view="hider"]').waitFor({ state: "detached" });
        await page.locator('[data-testid="hider-open-panel"]').click();
        await page.locator('[data-panel-view="hider"]').waitFor();
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "keep"
        );
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-copy"]').isEnabled(), true);
        exchange = await readExchange(page);
        assert.equal(exchange.clipboard.text, messageText);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("wide question view keeps the panel beside usable map space, supports keyboard focus and dark/light maps, and reveals clipboard failure fallback", {
    timeout: 90_000,
}, async () => {
    const question = landmarkMatchingQuestion(LONG_REFERENCE, {
        landmark: CHINESE_HOSPITAL,
        name: LONG_NAME,
        revision: null,
    });
    const device = await launchPage({
        url: questionLink(question),
        viewport: { width: 1280, height: 800 },
        geolocation: { mode: "delayed", point: CHINESE_HOSPITAL_PIN },
        clipboard: "fail",
    });
    const { page } = device;
    try {
        await page.locator(
            `[data-testid="hider-question-view"][data-reference="${LONG_REFERENCE}"]`
        ).waitFor();
        await waitForPinState(page, "locating");
        const panel = await page.locator('[data-panel-view="hider"]').boundingBox();
        const canvas = await page.locator(".mapboxgl-canvas").boundingBox();
        assert.ok(panel && canvas, "panel and map canvas have bounds");
        assert.ok(panel.x >= 0 && panel.x + panel.width < 500, "wide panel leaves most of the map usable");
        assert.ok(canvas.width >= 1280 && canvas.height >= 800, "map stays full-width on wide screens");
        assert.equal(
            await page.getByRole("button", { name: "Close question panel" }).count(),
            1
        );
        const closeBox = await page.getByRole("button", { name: "Close question panel" }).boundingBox();
        assert.ok(closeBox && closeBox.width >= 44 && closeBox.height >= 44);
        await assertPinTouchTargets(page, ["hider-confirm-pin", "hider-cancel-pin"]);
        await revealDetails(page, "hider-question-details");
        assert.match(
            await page.locator('[data-testid="hider-question-details"]').innerText(),
            /Extremely Long Community Health Campus Name/
        );
        assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
            true
        );

        // Keyboard focus reaches placement cancel control with visible focus.
        assert.equal(
            await tabToTestId(page, ["hider-cancel-pin", "hider-confirm-pin"]),
            "hider-cancel-pin"
        );
        const focusStyle = await page.evaluate(() => {
            const active = document.activeElement;
            if (!(active instanceof HTMLElement)) return null;
            const style = getComputedStyle(active);
            return { style: style.outlineStyle, width: style.outlineWidth };
        });
        assert.ok(focusStyle && focusStyle.style !== "none" && focusStyle.width !== "0px");

        // Manual map placement on wide screens requires explicit confirmation.
        await page.mouse.click(850, 420);
        await waitForPinState(page, "candidate");
        assert.equal(await page.locator('[data-testid="hider-confirm-pin"]').isEnabled(), true);
        await confirmPinCandidate(page);
        await page.locator('[data-testid="hider-pin"]').waitFor({ timeout: 4000 });
        await assertPinTouchTargets(page, ["hider-correct-pin", "hider-clear-pin"]);
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "none"
        );

        // Dark and light maps keep the panel usable and do not save Seeker preferences.
        await page.locator('[data-testid="hider-map-style"]').click();
        await page.waitForFunction(() =>
            document.querySelector('[data-testid="hider-question-view"]')?.getAttribute("data-map-style") === "dark"
        );
        assert.equal(await page.locator('[data-testid="hider-question-details"]').isVisible(), true);
        await page.locator('[data-testid="hider-map-style"]').click();
        await page.waitForFunction(() =>
            document.querySelector('[data-testid="hider-question-view"]')?.getAttribute("data-map-style") === "light"
        );
        assert.equal(await page.locator('[data-testid="hider-question-details"]').isVisible(), true);
        assert.equal(
            await page.evaluate(() => localStorage.getItem("jetlag-helper-preferences")),
            null
        );

        const answerBox = await page.locator('[data-testid="hider-answer-keep"]').boundingBox();
        assert.ok(answerBox && answerBox.height >= 44, "answer control has a touch target");
        await page.locator('[data-testid="hider-answer-keep"]').click();
        await page.locator('[data-testid="hider-confirm-answer"]').click();
        await page.locator('[data-testid="hider-confirmed-answer"][data-confirmed="keep"]').waitFor();

        await page.locator('[data-testid="hider-answer-handoff-copy"]').scrollIntoViewIfNeeded();
        await page.locator('[data-testid="hider-answer-handoff-copy"]').click();
        const fallback = page.locator(
            '[data-testid="hider-answer-handoff-fallback"][data-reason="copy-failed"]'
        );
        await fallback.waitFor();
        assert.match(await fallback.innerText(), /Couldn’t copy automatically/);
        assert.match(await fallback.innerText(), new RegExp(HANDOFF_COPY_FAILED.slice(0, 24)));
        const message = page.locator('[data-testid="hider-answer-handoff-message"]');
        assert.equal(await message.getAttribute("tabindex"), "0");
        const messageText = await message.textContent();
        assert.ok(messageText);
        const links = findDeployedLinks(messageText);
        assert.equal(links.length, 1);
        assert.equal(
            links[0].startsWith(`${MAP_URL.origin}${DEPLOYED_BASE_PATH}#answer=`),
            true,
            "Hider fallback reply uses an absolute deployed-base link"
        );
        const messageBox = await message.boundingBox();
        const panelBox = await page.locator('[data-panel-view="hider"]').boundingBox();
        assert.ok(messageBox && panelBox);
        assert.ok(messageBox.x >= panelBox.x && messageBox.x + messageBox.width <= panelBox.x + panelBox.width + 1);
        assert.equal(
            await page.evaluate(() => {
                const pre = document.querySelector('[data-testid="hider-answer-handoff-message"]');
                return pre instanceof HTMLElement && pre.scrollWidth <= pre.clientWidth + 1;
            }),
            true,
            "wide fallback message wraps the link within the panel"
        );
        await page.waitForFunction(() => {
            return document.activeElement?.getAttribute("data-testid") === "hider-answer-handoff-message";
        });
        assert.equal(
            await page.locator('[data-testid="hider-question-view"]').getAttribute("data-confirmed-answer"),
            "keep"
        );
        const exchange = await waitForExchange(
            page,
            (snapshot) => snapshot.clipboard.calls.length === 1,
            "wide failed copy"
        );
        assert.equal(exchange.clipboard.last?.outcome, "failed");
        assert.equal(await page.locator('[data-testid="hider-answer-handoff-status"]').innerText(), "");
        assert.equal(
            await page.locator('[data-testid="hider-answer-handoff-share"]').isEnabled(),
            true
        );
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
