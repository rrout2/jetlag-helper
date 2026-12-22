import assert from "node:assert/strict";
import type { Page } from "playwright-core";

import { parseQuestionLink } from "../src/utils/shareLinks.ts";
import {
    findDeployedLinks,
    readExchange,
} from "./exchangeHarness.ts";
import { SAVE_DELAY_MS } from "./thermometerHost.ts";

type WindowProbe = {
    __sameDocument?: string;
    __tearHarness?: {
        snapshot(): {
            handoff: { calls: Array<{ outcome: string }> };
            clipboard: { calls: Array<{ outcome: string }> };
        };
    };
};

export async function advance(page: Page) {
    await page.clock.fastForward(SAVE_DELAY_MS);
}

export async function waitEnabled(page: Page, testId: string) {
    await page.waitForFunction((id) => {
        const button = document.querySelector(
            `[data-testid="${id}"]`
        ) as HTMLButtonElement | null;
        return Boolean(button && !button.disabled);
    }, testId);
}

export async function continueRadarRadius(page: Page, radius?: string) {
    await page
        .locator('[data-testid="radar-form"][data-guided-step="radius"]')
        .waitFor();
    if (radius !== undefined) {
        await page.getByTestId("radar-radius").fill(radius);
        await advance(page);
    }
    await waitEnabled(page, "radar-radius-continue");
    await page.getByTestId("radar-radius-continue").click();
    await advance(page);
    await page
        .locator('[data-testid="radar-form"][data-guided-step="origin"]')
        .waitFor();
}

export async function confirmRadarCenter(page: Page) {
    await page
        .locator('[data-testid="radar-form"][data-guided-step="origin"]')
        .waitFor();
    await page.waitForFunction(() =>
        document.querySelector('[data-testid="radar-center-status"]')?.textContent?.includes(
            "lat, lng"
        )
    );
    await waitEnabled(page, "radar-confirm-center");
    await page.getByTestId("radar-confirm-center").click();
    await advance(page);
    await page
        .locator('[data-testid="radar-form"][data-guided-step="preview"]')
        .waitFor();
}

export async function advanceRadarToPreview(page: Page, radius?: string) {
    await continueRadarRadius(page, radius);
    await confirmRadarCenter(page);
    await page
        .locator('[data-testid="radar-form"][data-guided-step="preview"]')
        .waitFor();
}

export async function openSharingFromPreview(page: Page) {
    const toggle = page.getByTestId("guided-share-toggle");
    await toggle.waitFor();
    assert.equal(await page.getByTestId("guided-actions").count(), 0);
    assert.equal(await page.getByTestId("record-manually").count(), 0);
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    assert.equal(await page.getByTestId("text-handoff-share").count(), 0);
    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    assert.equal(await page.getByTestId("record-manually").count(), 0);
    await page.getByTestId("text-handoff-share").waitFor();
    await waitEnabled(page, "text-handoff-share");
    await waitEnabled(page, "text-handoff-copy");
}

export async function waitRadarPreviewReady(page: Page) {
    await page
        .locator('[data-testid="radar-form"][data-guided-step="preview"]')
        .waitFor();
    await openSharingFromPreview(page);
}

export async function confirmMatchingSelection(page: Page) {
    await page
        .locator('[data-testid="matching-panel"][data-guided-step="selection"]')
        .waitFor();
    await waitEnabled(page, "matching-confirm-selection");
    await page.getByTestId("matching-confirm-selection").click();
    await advance(page);
    await page
        .locator('[data-testid="matching-panel"][data-guided-step="preview"]')
        .waitFor();
}

export async function askRadarReady(page: Page) {
    await page.getByTestId("nav-ask").click();
    await advance(page);
    await page.getByTestId("ask-panel").waitFor();
    await page.getByTestId("ask-radar").click();
    await advance(page);
    await page
        .locator('[data-testid="radar-form"][data-guided-step="radius"]')
        .waitFor();
    await page
        .locator('[data-testid="radar-radius-preset"][data-preset-miles="1"]')
        .click();
    await advance(page);
    await confirmRadarCenter(page);
    await waitRadarPreviewReady(page);
}

export async function shareHandoff(page: Page, testId: string): Promise<string> {
    const before = (await readExchange(page)).handoff.calls.length;
    await page.getByTestId(testId).click();
    await page.waitForFunction((previous) => {
        const harness = (window as unknown as WindowProbe).__tearHarness;
        if (!harness) return false;
        return harness.snapshot().handoff.calls.length > previous;
    }, before);
    const snapshot = await readExchange(page);
    const message = snapshot.handoff.last?.data.text;
    assert.ok(message, "expected a prepared handoff message");
    return message;
}

export async function shareToOutcome(
    page: Page,
    outcome: "returned" | "cancelled" | "failed"
) {
    const before = (await readExchange(page)).handoff.calls.length;
    await page.getByTestId("text-handoff-share").click();
    await page.waitForFunction(
        ({ previous, expected }) => {
            const harness = (window as unknown as WindowProbe).__tearHarness;
            if (!harness) return false;
            const snapshot = harness.snapshot();
            return (
                snapshot.handoff.calls.length > previous &&
                snapshot.handoff.calls[snapshot.handoff.calls.length - 1].outcome ===
                    expected
            );
        },
        { previous: before, expected: outcome }
    );
}

export async function copyToOutcome(
    page: Page,
    testId: string,
    outcome: "succeeded" | "failed"
) {
    const before = (await readExchange(page)).clipboard.calls.length;
    await page.getByTestId(testId).click();
    await page.waitForFunction(
        ({ previous, expected }) => {
            const harness = (window as unknown as WindowProbe).__tearHarness;
            if (!harness) return false;
            const snapshot = harness.snapshot();
            return (
                snapshot.clipboard.calls.length > previous &&
                snapshot.clipboard.calls[snapshot.clipboard.calls.length - 1].outcome ===
                    expected
            );
        },
        { previous: before, expected: outcome }
    );
    const snapshot = await readExchange(page);
    return snapshot.clipboard.lastText;
}

export function questionFromMessage(message: string) {
    const [link] = findDeployedLinks(message);
    assert.ok(link, "expected a question link in the message");
    const parsed = parseQuestionLink(link);
    assert.ok(parsed.ok);
    if (!parsed.ok) throw new Error("Invalid generated question link");
    return { link, linkObj: parsed.link };
}

export async function askRadarShare(page: Page): Promise<{
    message: string;
    link: string;
    reference: string;
}> {
    await askRadarReady(page);
    const message = await shareHandoff(page, "text-handoff-share");
    await advance(page);
    await page.getByTestId("pending-panel").waitFor();
    const { link, linkObj } = questionFromMessage(message);
    return { message, link, reference: linkObj.reference };
}

export async function markSameDocument(page: Page) {
    await page.evaluate(() => {
        (window as unknown as WindowProbe).__sameDocument = "kept";
    });
}

export async function assertSameDocument(page: Page) {
    assert.equal(
        await page.evaluate(
            () => (window as unknown as WindowProbe).__sameDocument
        ),
        "kept",
        "route change happened without a document reload"
    );
}

export async function setLocationHref(page: Page, href: string) {
    await page.evaluate((next) => {
        window.location.href = next;
    }, href);
}

export async function openAnswerReview(page: Page, answerLink: string) {
    await setLocationHref(page, answerLink);
    await page.getByTestId("answer-review-panel").waitFor();
    await advance(page);
}

export async function dismissReview(page: Page) {
    await page.getByTestId("answer-review-dismiss").click();
    await page.getByTestId("answer-review-panel").waitFor({ state: "detached" });
}

export async function recordReview(page: Page) {
    const record = page.getByRole("button", { name: "Record answer", exact: true });
    assert.equal(await record.count(), 1);
    await record.click();
    await advance(page);
    await page.getByTestId("answer-summary").waitFor();
}
