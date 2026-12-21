import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";

import { launchPage, SAVE_DELAY_MS } from "./thermometerHost.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };
const PANEL = '[data-testid="clue-panel-body"]';

async function advance(page: Page) {
    await page.clock.fastForward(SAVE_DELAY_MS);
}

async function openAsk(page: Page) {
    await page.getByTestId("nav-ask").click();
    await page.getByTestId("ask-panel").waitFor();
}

async function collapseAndReopen(page: Page, formTestId: string) {
    await page.getByTestId("seeker-panel-collapse").click();
    await page.locator(`${PANEL}[data-collapsed="true"]`).waitFor();
    assert.equal(await page.getByTestId(formTestId).isVisible(), false);
    assert.equal(await page.getByTestId("draft-banner").count(), 0);
    assert.equal(await page.getByTestId("draft-resume").count(), 0);
    await page.getByTestId("seeker-panel-reopen").click();
    await page.locator(`${PANEL}[data-collapsed="false"]`).waitFor();
    assert.equal(await page.getByTestId(formTestId).isVisible(), true);
    assert.equal(await page.getByTestId("draft-banner").count(), 0);
    assert.equal(await page.getByTestId("draft-resume").count(), 0);
}

async function closeAndDiscardDraft(page: Page) {
    await page.getByTestId("clue-panel-close").click();
    await page.locator(PANEL).waitFor({ state: "detached" });
    await openAsk(page);
    await page.getByTestId("draft-banner").waitFor();
    await page.getByTestId("draft-discard").click();
    await advance(page);
}

test("F Ask rows carry numbered ink tiles and preview questions use the display serif", { timeout: 60_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 390, height: 844 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);
        await openAsk(page);
        const row = await page.getByTestId("ask-radar").evaluate((element) => {
            const style = getComputedStyle(element);
            const index = element.firstElementChild;
            const icon = element.children[1];
            const title = element.querySelector("strong");
            return {
                background: style.backgroundColor,
                border: style.borderTopColor,
                radius: style.borderTopLeftRadius,
                height: element.getBoundingClientRect().height,
                indexText: index?.textContent?.trim() ?? "",
                iconBorder: icon ? getComputedStyle(icon).borderTopColor : "",
                titleFamily: title ? getComputedStyle(title).fontFamily : "",
                titleWeight: title ? getComputedStyle(title).fontWeight : "",
            };
        });
        assert.equal(row.background, "rgb(255, 252, 244)", "row uses F raised paper");
        assert.equal(row.border, "rgb(110, 122, 122)", "row uses the strong F rule");
        assert.equal(row.radius, "6px", "Ask rows use card radius");
        assert.ok(row.height >= 44, "Ask rows keep a 44px touch target");
        assert.equal(row.indexText, "01", "Ask rows expose the F index");
        assert.equal(row.iconBorder, "rgb(23, 36, 44)", "icon tile uses the ink boundary");
        assert.match(row.titleFamily, /Helvetica Neue|system-ui|sans-serif/);
        assert.equal(row.titleWeight, "700");

        await page.getByTestId("ask-radar").click();
        await page.locator('[data-testid="radar-form"][data-guided-step="radius"]').waitFor();
        await page.getByTestId("radar-radius-continue").click();
        await page.locator('[data-testid="radar-form"][data-guided-step="origin"]').waitFor();
        await page.waitForSelector('[data-testid="radar-confirm-center"]:not([disabled])');
        await page.getByTestId("radar-confirm-center").click();
        await page.locator('[data-testid="radar-form"][data-guided-step="preview"]').waitFor();
        const question = await page.locator('[data-testid="radar-form"] p').first().evaluate((element) => {
            const style = getComputedStyle(element);
            return {
                family: style.fontFamily,
                size: style.fontSize,
                color: style.color,
            };
        });
        assert.match(question.family, /Iowan Old Style|Georgia|serif/);
        assert.equal(question.size, "19px", "preview headings use the F preview size");
        assert.equal(question.color, "rgb(23, 36, 44)", "preview headings use F ink");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("guided steps announce aria-current and move focus to the new prompt", { timeout: 60_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 390, height: 844 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);
        await openAsk(page);
        await page.getByTestId("ask-radar").click();
        await page.locator('[data-testid="radar-form"][data-guided-step="radius"]').waitFor();
        assert.equal(
            await page.locator('[aria-label="Progress"] [aria-current="step"]').innerText(),
            "Radius"
        );
        assert.equal(
            await page.locator('[aria-label="Progress"] [aria-current="step"]').count(),
            1
        );

        await page.getByTestId("radar-radius-continue").click();
        await page.locator('[data-testid="radar-form"][data-guided-step="origin"]').waitFor();
        await page.waitForFunction(() => {
            const current = document.querySelector('[aria-label="Progress"] [aria-current="step"]');
            return current !== null && getComputedStyle(current).borderTopColor === "rgb(14, 106, 95)";
        });
        const origin = await page.evaluate(() => {
            const current = document.querySelector('[aria-label="Progress"] [aria-current="step"]');
            const active = document.activeElement;
            return {
                currentText: current?.textContent?.trim() ?? "",
                currentBorder: current ? getComputedStyle(current).borderTopColor : "",
                activeTag: active?.tagName ?? "",
                activeText: active?.textContent?.trim() ?? "",
            };
        });
        assert.equal(origin.currentText, "Origin");
        assert.equal(origin.currentBorder, "rgb(14, 106, 95)", "current step uses action colour");
        assert.equal(origin.activeTag, "H3", "advancing focuses the new prompt heading");
        assert.match(origin.activeText, /Confirm the center/);

        await page.getByRole("button", { name: "Edit Radius", exact: true }).click();
        await page.locator('[data-testid="radar-form"][data-guided-step="radius"]').waitFor();
        assert.equal(
            await page.locator('[aria-label="Progress"] [aria-current="step"]').innerText(),
            "Radius"
        );
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("short landscape Matching categories page two at a time and keep search", { timeout: 60_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 844, height: 390 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);
        await openAsk(page);
        await page.getByTestId("ask-matching").click();
        await page.locator('[data-testid="matching-panel"][data-guided-step="category"]').waitFor();

        const choices = page.locator('[data-testid="matching-category"]');
        assert.equal(await choices.count(), 2, "short landscape pages two categories to preserve step height");
        assert.equal(await page.getByTestId("matching-category-page").innerText(), "1 / 5");
        const firstPage = await choices.allInnerTexts();

        await page.getByTestId("matching-category-next").click();
        assert.equal(await page.getByTestId("matching-category-page").innerText(), "2 / 5");
        assert.notDeepEqual(await choices.allInnerTexts(), firstPage);

        await page.getByTestId("matching-category-search").fill("hosp");
        assert.equal(await choices.count(), 1);
        assert.equal(await choices.first().innerText(), "Hospitals");
        assert.equal(await page.getByTestId("matching-category-pager").count(), 0);
        assert.match(
            await page.getByTestId("matching-category-search-status").textContent() ?? "",
            /1 of 10 categories shown/
        );

        await page.getByTestId("matching-category-search-clear").click();
        assert.equal(await choices.count(), 2);
        assert.equal(await page.getByTestId("matching-category-page").innerText(), "1 / 5");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("collapse and reopen mid-input restores Radar, Matching and Thermometer without a Resume banner", { timeout: 90_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 375, height: 667 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await advance(page);

        // Radar: typed custom radius survives collapse/reopen.
        await openAsk(page);
        await page.getByTestId("ask-radar").click();
        await page.locator('[data-testid="radar-form"][data-guided-step="radius"]').waitFor();
        await page.getByTestId("radar-radius").fill("2.5");
        await collapseAndReopen(page, "radar-form");
        await page.locator('[data-testid="radar-form"][data-guided-step="radius"]').waitFor();
        assert.equal(await page.getByTestId("radar-radius").inputValue(), "2.5");
        await closeAndDiscardDraft(page);

        // Matching: the live category query survives collapse/reopen.
        await page.getByTestId("ask-matching").click();
        await page.locator('[data-testid="matching-panel"][data-guided-step="category"]').waitFor();
        await page.getByTestId("matching-category-search").fill("hosp");
        await collapseAndReopen(page, "matching-panel");
        await page.locator('[data-testid="matching-panel"][data-guided-step="category"]').waitFor();
        assert.equal(await page.getByTestId("matching-category-search").inputValue(), "hosp");
        await closeAndDiscardDraft(page);

        // Thermometer: the custom target survives collapse/reopen.
        await page.getByTestId("ask-thermometer").click();
        await page.locator('[data-testid="thermometer-panel"][data-guided-step="distance"]').waitFor();
        await page.getByTestId("thermometer-target-input").fill("2.25");
        await collapseAndReopen(page, "thermometer-panel");
        await page.locator('[data-testid="thermometer-panel"][data-guided-step="distance"]').waitFor();
        assert.equal(await page.getByTestId("thermometer-target-input").inputValue(), "2.25");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
