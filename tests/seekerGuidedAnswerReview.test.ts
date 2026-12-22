import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";

import { buildAnswerLink } from "../src/utils/shareLinks.ts";
import { deployedUrl } from "./exchangeHarness.ts";
import { advance, advanceRadarToPreview } from "./seekerRenderedHelpers.ts";
import { launchPage } from "./thermometerHost.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };
const REFERENCE = "11111111-1111-4111-8111-111111111111";

function pendingGame() {
    const question = {
        kind: "radar" as const,
        center: CENTER,
        radiusMiles: 1,
    };
    return {
        version: 2,
        clues: [],
        pendingQuestions: [{
            id: REFERENCE,
            askedAt: "2026-01-01T00:00:00.000Z",
            question,
            finalized: { reference: REFERENCE, question },
        }],
    };
}

async function seedGame(page: Page) {
    await page.context().addInitScript((state) => {
        if (sessionStorage.getItem("__guided-answer-seeded")) return;
        localStorage.setItem("jetlag-helper-state", JSON.stringify(state));
        sessionStorage.setItem("__guided-answer-seeded", "1");
    }, pendingGame());
    await page.reload();
    await page.locator(".mapboxgl-canvas").waitFor();
    await advance(page);
}

async function storedGame(page: Page) {
    return page.evaluate(() => {
        const raw = localStorage.getItem("jetlag-helper-state");
        return raw
            ? JSON.parse(raw) as {
                  clues: unknown[];
                  pendingQuestions: Array<{ id: string }>;
              }
            : null;
    });
}

async function assertNoHorizontalScroll(page: Page, testId: string) {
    const metrics = await page.evaluate((id) => {
        const sheet = document.querySelector('[data-testid="clue-panel-body"]');
        const root = document.querySelector(`[data-testid="${id}"]`);
        if (!sheet || !root) return null;
        const bounds = sheet.getBoundingClientRect();
        const overflowing = Array.from(root.querySelectorAll("*"))
            .filter((element) => {
                const rect = element.getBoundingClientRect();
                if (rect.width === 0 && rect.height === 0) return false;
                return rect.left < bounds.left - 1 || rect.right > bounds.right + 1;
            })
            .map((element) => element.tagName);
        return {
            documentWidth: document.documentElement.scrollWidth,
            viewportWidth: window.innerWidth,
            sheetScrollWidth: sheet.scrollWidth,
            sheetClientWidth: sheet.clientWidth,
            overflowing,
        };
    }, testId);
    assert.ok(metrics, "expected the open panel to be rendered");
    assert.equal(metrics.documentWidth <= metrics.viewportWidth, true);
    assert.equal(metrics.sheetScrollWidth <= metrics.sheetClientWidth + 1, true);
    assert.deepEqual(metrics.overflowing, []);
}

test("pending manual answer previews the real map effect before recording at 320px", { timeout: 60_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 320, height: 568 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await seedGame(page);
        await page.getByTestId("pending-indicator").click();
        await advance(page);
        await page.getByTestId("pending-open").first().click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        await assertNoHorizontalScroll(page, "pending-panel");

        assert.equal(await page.getByTestId("pending-answer-exclude").count(), 0);
        await page.getByTestId("pending-enter-answer").click();
        assert.equal(await page.getByTestId("text-handoff-share").count(), 0);
        assert.equal(await page.getByTestId("pending-record-answer").count(), 0);
        await assertNoHorizontalScroll(page, "pending-panel");
        await page.getByTestId("pending-answer-exclude").click();
        await advance(page);
        assert.equal(await page.getByTestId("pending-panel").count(), 1);
        assert.match(await page.getByTestId("pending-panel").innerText(), /2\/2/);
        await assertNoHorizontalScroll(page, "pending-panel");
        assert.match(
            await page.getByTestId("pending-panel-impact").innerText(),
            /eliminated/
        );
        assert.match(
            await page.getByTestId("pending-panel-remaining").innerText(),
            /of the city remains/
        );
        assert.equal(
            await page
                .locator("[data-answer-preview]")
                .first()
                .getAttribute("data-answer-preview"),
            "exclude"
        );
        assert.equal(
            await page
                .locator("[data-answer-preview]")
                .first()
                .getAttribute("data-answer-preview-source"),
            "pending"
        );
        const previewed = await storedGame(page);
        assert.equal(previewed?.clues.length, 0);
        assert.equal(previewed?.pendingQuestions.length, 1);

        // Editing the earlier choice keeps the selection and previews again.
        await page.getByRole("button", { name: "Edit Answer", exact: true }).click();
        await advance(page);
        assert.equal(
            await page.getByTestId("pending-answer-exclude").getAttribute("aria-pressed"),
            "true"
        );
        await page.getByTestId("pending-answer-keep").click();
        await advance(page);
        assert.equal(
            await page
                .locator("[data-answer-preview]")
                .first()
                .getAttribute("data-answer-preview"),
            "keep"
        );
        assert.match(
            await page.getByTestId("pending-panel-impact").innerText(),
            /93% of the possible area eliminated/
        );

        await page.getByTestId("pending-record-answer").click();
        await advance(page);
        await page.getByTestId("answer-summary").waitFor();
        const recorded = await storedGame(page);
        assert.equal(recorded?.clues.length, 1);
        assert.equal(recorded?.pendingQuestions.length, 0);
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*1/);

        await page.getByTestId("answer-summary-undo").click();
        await advance(page);
        const undone = await storedGame(page);
        assert.equal(undone?.clues.length, 0);
        assert.equal(undone?.pendingQuestions[0]?.id, REFERENCE);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("incoming answer review previews the real map effect before recording at 320px", { timeout: 60_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 320, height: 568 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await seedGame(page);
        const answerLink = deployedUrl(
            buildAnswerLink({ reference: REFERENCE, answer: "keep" })
        ).href;
        await page.evaluate((href) => {
            window.location.href = href;
        }, answerLink);
        await page.getByTestId("answer-review-panel").waitFor();
        await advance(page);
        assert.equal(await page.getByTestId("answer-review-panel").count(), 1);
        assert.equal(await page.getByTestId("answer-review-question").isVisible(), false);
        await page.getByText("Question details", { exact: true }).click();
        assert.match(
            await page.getByTestId("answer-review-question").innerText(),
            /Center: 37\.77490, -122\.41940[\s\S]*Radius: 1 mile/
        );
        assert.match(
            await page.getByTestId("answer-review-answer").innerText(),
            /Yes, inside/
        );
        assert.match(
            await page.getByTestId("answer-review-impact").innerText(),
            /eliminated/
        );
        assert.match(
            await page.getByTestId("answer-review-remaining").innerText(),
            /of the city remains/
        );
        assert.equal(
            await page
                .locator("[data-answer-preview]")
                .first()
                .getAttribute("data-answer-preview"),
            "keep"
        );
        assert.equal(
            await page
                .locator("[data-answer-preview]")
                .first()
                .getAttribute("data-answer-preview-source"),
            "review"
        );
        assert.equal((await storedGame(page))?.clues.length, 0);
        await assertNoHorizontalScroll(page, "answer-review-panel");

        // The editable trail can go back without recording anything.
        await page.getByRole("button", { name: "Edit Question", exact: true }).click();
        await advance(page);
        assert.equal(await page.getByTestId("answer-review-record").count(), 0);
        assert.match(await page.getByTestId("answer-review-panel").innerText(), /1\/3/);
        await page.getByTestId("answer-review-next").click();
        await advance(page);
        await page.getByTestId("answer-review-next").click();
        await advance(page);
        assert.equal(await page.getByTestId("answer-review-record").count(), 1);

        await page.getByTestId("answer-review-record").click();
        await advance(page);
        await page.getByTestId("answer-summary").waitFor();
        const recorded = await storedGame(page);
        assert.equal(recorded?.clues.length, 1);
        assert.equal(recorded?.pendingQuestions.length, 0);
        assert.equal(await page.getByTestId("answer-summary").getAttribute("data-answer"), "keep");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("Radar finalizes on one preview-led surface with inline impact, mutual share exclusion and explicit record at 320px", { timeout: 60_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 320, height: 568 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await page.getByTestId("nav-ask").click();
        await page.getByTestId("ask-radar").click();
        await advance(page);
        await advanceRadarToPreview(page);
        await assertNoHorizontalScroll(page, "radar-form");
        for (const removed of [
            "guided-preview-continue",
            "guided-actions",
            "guided-open-share",
            "record-manually",
            "guided-manual",
            "guided-confirm",
        ]) {
            assert.equal(await page.getByTestId(removed).count(), 0, `${removed} is not a separate step`);
        }
        assert.equal(await page.getByTestId("radar-preview-keep").getAttribute("aria-pressed"), "false");
        assert.equal(await page.getByTestId("radar-preview-exclude").getAttribute("aria-pressed"), "false");
        assert.match(await page.getByTestId("radar-preview-note").innerText(), /expand its map effect/i);
        assert.equal(await page.getByTestId("radar-save-inside").count(), 0);
        assert.equal(await page.getByTestId("radar-save-outside").count(), 0);
        assert.equal(await page.getByTestId("text-handoff-share").count(), 0);
        assert.equal(await page.getByTestId("guided-share-toggle").getAttribute("aria-expanded"), "false");
        assert.equal(await page.getByTestId("radar-save-pending").isVisible(), true);

        await page.getByTestId("radar-preview-keep").click();
        await assertNoHorizontalScroll(page, "radar-form");
        assert.equal(await page.getByTestId("radar-preview-keep").getAttribute("aria-pressed"), "true");
        assert.equal(await page.getByTestId("radar-preview-keep").getAttribute("aria-expanded"), "true");
        assert.match(await page.getByTestId("radar-preview-detail").innerText(), /of the city remains/i);
        assert.match(await page.getByTestId("radar-preview-detail").innerText(), /eliminated/i);
        const keepRecord = page.getByTestId("radar-save-inside");
        assert.equal(await keepRecord.isVisible(), true);
        assert.match(await keepRecord.innerText(), /Record as Hider/);
        assert.equal(await keepRecord.isEnabled(), true);

        await page.getByTestId("guided-share-toggle").click();
        await assertNoHorizontalScroll(page, "radar-form");
        assert.equal(await page.getByTestId("guided-share-toggle").getAttribute("aria-expanded"), "true");
        assert.equal(await page.getByTestId("radar-preview-keep").getAttribute("aria-pressed"), "false");
        assert.equal(await page.getByTestId("radar-save-inside").count(), 0);
        await page.getByTestId("text-handoff-share").waitFor();
        assert.equal(await page.getByTestId("text-handoff-share").isVisible(), true);

        await page.getByTestId("radar-preview-exclude").click();
        await assertNoHorizontalScroll(page, "radar-form");
        assert.equal(await page.getByTestId("guided-share-toggle").getAttribute("aria-expanded"), "false");
        assert.equal(await page.getByTestId("radar-preview-exclude").getAttribute("aria-pressed"), "true");
        assert.equal(await page.getByTestId("text-handoff-share").count(), 0);
        assert.match(await page.getByTestId("radar-save-outside").innerText(), /Record as Hider/);
        assert.equal(await page.getByTestId("radar-save-outside").isEnabled(), true);
        assert.equal((await storedGame(page))?.clues.length ?? 0, 0);

        await page.getByTestId("guided-preview-clear").click();
        assert.equal(await page.getByTestId("radar-preview-exclude").getAttribute("aria-pressed"), "false");
        assert.equal(await page.getByTestId("radar-save-outside").count(), 0);
        assert.equal(
            await page.evaluate(() => document.activeElement?.getAttribute("data-testid")),
            "radar-preview-exclude",
            "clearing the preview returns focus to the selected card"
        );

        await page.getByTestId("radar-preview-exclude").click();
        await page.getByTestId("radar-save-outside").click();
        await advance(page);
        await page.getByTestId("answer-summary").waitFor();
        assert.equal(await page.getByTestId("answer-summary").getAttribute("data-answer"), "exclude");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

async function recordRadarManually(page: Page, answer: "keep" | "exclude") {
    await page.getByTestId("nav-ask").click();
    await page.getByTestId("ask-radar").click();
    await advance(page);
    await advanceRadarToPreview(page);
    const card = page.getByTestId(`radar-preview-${answer}`);
    if ((await card.getAttribute("aria-pressed")) !== "true") await card.click();
    const record = page.getByTestId(
        answer === "keep" ? "radar-save-inside" : "radar-save-outside"
    );
    await record.waitFor();
    if (!(await record.isEnabled())) {
        await page.waitForFunction((id) => {
            const button = document.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null;
            return Boolean(button && !button.disabled);
        }, answer === "keep" ? "radar-save-inside" : "radar-save-outside");
    }
    await record.click();
    await advance(page);
    await page.getByTestId("answer-summary").waitFor();
}

async function tabToTestId(page: Page, testId: string) {
    await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    for (let index = 0; index < 120; index++) {
        await page.keyboard.press("Tab");
        const active = await page.evaluate(
            () => document.activeElement?.getAttribute("data-testid") ?? null
        );
        if (active === testId) return;
    }
    assert.fail(`Tab never reached ${testId}`);
}

async function assertSummaryLayout(page: Page, viewport: { width: number; height: number }) {
    const layout = await page.evaluate(() => {
        const summary = document.querySelector('[data-testid="answer-summary"]');
        const dismiss = document.querySelector('[data-testid="answer-summary-dismiss"]');
        if (!summary || !dismiss) return null;
        const summaryRect = summary.getBoundingClientRect();
        const dismissRect = dismiss.getBoundingClientRect();
        return {
            documentWidth: document.documentElement.scrollWidth,
            viewportWidth: window.innerWidth,
            summary: {
                left: summaryRect.left,
                top: summaryRect.top,
                right: summaryRect.right,
                bottom: summaryRect.bottom,
            },
            dismiss: {
                left: dismissRect.left,
                top: dismissRect.top,
                right: dismissRect.right,
                bottom: dismissRect.bottom,
                width: dismissRect.width,
                height: dismissRect.height,
            },
        };
    });
    assert.ok(layout, "expected the answer summary and its dismiss button");
    assert.equal(layout.documentWidth <= layout.viewportWidth, true);
    assert.ok(layout.summary.left >= 0 && layout.summary.right <= viewport.width);
    assert.ok(layout.summary.top >= 0 && layout.summary.bottom <= viewport.height);
    assert.ok(layout.dismiss.left >= layout.summary.left - 1);
    assert.ok(layout.dismiss.right <= layout.summary.right + 1);
    assert.ok(layout.dismiss.top >= layout.summary.top - 1);
    assert.ok(layout.dismiss.bottom <= layout.summary.bottom + 1);
    assert.ok(
        layout.dismiss.width >= 44 && layout.dismiss.height >= 44,
        `dismiss meets the 44px target (got ${layout.dismiss.width}x${layout.dismiss.height})`
    );
}

test("answer summary dismisses with a visible icon button without changing the clue and returns for the next clue at 320px", { timeout: 60_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 320, height: 568 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await recordRadarManually(page, "keep");
        await assertSummaryLayout(page, { width: 320, height: 568 });
        const dismiss = page.getByRole("button", { name: "Dismiss answer summary" });
        assert.equal(await dismiss.count(), 1);
        assert.equal(
            await page.getByTestId("answer-summary-dismiss").evaluate((button) =>
                button.querySelector("svg")?.getAttribute("aria-hidden")
            ),
            "true"
        );

        // Enter dismisses while keeping the saved clue.
        await tabToTestId(page, "answer-summary-dismiss");
        const focusStyle = await page.evaluate(() => {
            const active = document.activeElement;
            if (!(active instanceof HTMLElement)) return null;
            const style = getComputedStyle(active);
            return { outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth };
        });
        assert.ok(focusStyle && focusStyle.outlineStyle !== "none" && focusStyle.outlineWidth !== "0px");
        await page.keyboard.press("Enter");
        await page.getByTestId("answer-summary").waitFor({ state: "detached" });
        assert.equal((await storedGame(page))?.clues.length, 1);
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*1/);

        // A conflicting answer shows a fresh summary with Review, Undo and dismiss.
        await recordRadarManually(page, "exclude");
        assert.equal(
            await page.getByTestId("answer-summary").getAttribute("data-conflict"),
            "true"
        );
        assert.equal(await page.getByTestId("answer-summary-review").count(), 1);
        assert.equal(await page.getByTestId("answer-summary-undo").count(), 1);
        await assertSummaryLayout(page, { width: 320, height: 568 });
        await tabToTestId(page, "answer-summary-dismiss");
        await page.keyboard.press("Space");
        await page.getByTestId("answer-summary").waitFor({ state: "detached" });
        assert.equal((await storedGame(page))?.clues.length, 2);
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*2/);

        // The timeout still clears a fresh summary without changing its clue.
        await recordRadarManually(page, "keep");
        assert.equal(
            await page.getByTestId("answer-summary").getAttribute("data-answer"),
            "keep"
        );
        await page.clock.fastForward(12_000);
        await page.getByTestId("answer-summary").waitFor({ state: "detached" });
        assert.equal((await storedGame(page))?.clues.length, 3);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
