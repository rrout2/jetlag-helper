import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";

import {
    buildAnswerLink,
    parseQuestionLink,
} from "../src/utils/shareLinks.ts";
import {
    deployedUrl,
    findDeployedLinks,
    readExchange,
} from "./exchangeHarness.ts";
import {
    createRadarQuestion,
    questionLink,
} from "./hiderQuestionFixtures.ts";
import { SAVE_DELAY_MS, launchIsolatedDevices, launchPage } from "./thermometerHost.ts";
import { confirmMatchingSelection, openSharingFromPreview } from "./seekerRenderedHelpers.ts";

const POINT = { latitude: 37.7749, longitude: -122.4194 };

async function advance(page: Page) {
    await page.clock.fastForward(SAVE_DELAY_MS);
}

async function waitEnabled(page: Page, testId: string) {
    await page.waitForFunction((id) => {
        const button = document.querySelector(
            `[data-testid="${id}"]`
        ) as HTMLButtonElement | null;
        return Boolean(button && !button.disabled);
    }, testId);
}

async function askRadarReady(page: Page) {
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
    await page.waitForFunction(() =>
        document.querySelector('[data-testid="radar-center-status"]')?.textContent?.includes(
            "lat, lng"
        )
    );
    await waitEnabled(page, "radar-confirm-center");
    await page.getByTestId("radar-confirm-center").click();
    await advance(page);
    await page.locator('[data-testid="radar-form"][data-guided-step="preview"]').waitFor();
    await waitEnabled(page, "radar-save-pending");
}

async function forceStorageFailure(page: Page) {
    await page.evaluate(() => {
        const scope = window as unknown as { __setItem?: unknown };
        scope.__setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = () => {
            throw new DOMException("QuotaExceededError");
        };
    });
}

async function restoreStorage(page: Page) {
    await page.evaluate(() => {
        const scope = window as unknown as { __setItem?: unknown };
        if (typeof scope.__setItem === "function") {
            Storage.prototype.setItem = scope.__setItem as typeof Storage.prototype.setItem;
        }
    });
}

test("awaiting-question copy and share persist before exposing a link or fail without Copied", { timeout: 60_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: POINT },
        },
    });
    try {
        const page = devices.seeker.page;
        await askRadarReady(page);
        await page.getByTestId("radar-save-pending").click();
        await page.getByTestId("pending-indicator").waitFor({ state: "visible" });
        await page.getByTestId("pending-indicator").click();
        await page.getByTestId("pending-row").first().waitFor();
        const pendingId = await page
            .getByTestId("pending-row")
            .first()
            .getAttribute("data-pending-id");
        assert.ok(pendingId);
        await page.getByTestId("pending-open").first().click();
        await page.getByTestId("pending-panel").waitFor();

        await forceStorageFailure(page);
        const before = await readExchange(page);
        await page.getByTestId("text-handoff-copy").click();
        await page.getByTestId("text-handoff-error").waitFor();
        assert.match(
            await page.getByTestId("text-handoff-error").innerText(),
            /Couldn’t save the question/
        );
        assert.equal(
            await page.getByTestId("text-handoff-status").innerText(),
            "",
            "a failed save never claims Copied"
        );
        assert.equal(await page.getByTestId("text-handoff-message").count(), 0);
        const failedCopy = await readExchange(page);
        assert.equal(failedCopy.clipboard.calls.length, before.clipboard.calls.length);
        assert.equal(failedCopy.handoff.calls.length, before.handoff.calls.length);

        await page.getByTestId("text-handoff-share").click();
        await page.getByTestId("text-handoff-error").waitFor();
        const failedShare = await readExchange(page);
        assert.equal(failedShare.handoff.calls.length, before.handoff.calls.length);
        const unsaved = await page.evaluate(() =>
            JSON.parse(localStorage.getItem("jetlag-helper-state") ?? "null") as {
                pendingQuestions?: unknown[];
            } | null
        );
        assert.equal(
            unsaved?.pendingQuestions?.length ?? 0,
            0,
            "the failed save left no pending question in storage"
        );

        await restoreStorage(page);
        await page.getByTestId("text-handoff-copy").click();
        await page.waitForFunction(
            (previous) => {
                const harness = (window as unknown as {
                    __tearHarness?: {
                        snapshot(): { clipboard: { calls: unknown[] } };
                    };
                }).__tearHarness;
                return Boolean(
                    harness && harness.snapshot().clipboard.calls.length > previous
                );
            },
            before.clipboard.calls.length
        );
        await page.getByTestId("text-handoff-status").filter({ hasText: "Copied" }).waitFor();
        const copied = (await readExchange(page)).clipboard.text;
        assert.ok(copied);

        // The durable pending question reshapes its exact frozen link after reload.
        await page.reload();
        await advance(page);
        await page.getByTestId("pending-indicator").click();
        await page.getByTestId("pending-open").first().click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        const beforeShare = (await readExchange(page)).handoff.calls.length;
        await page.getByTestId("text-handoff-share").click();
        await page.waitForFunction(
            (previous) => {
                const harness = (window as unknown as {
                    __tearHarness?: {
                        snapshot(): { handoff: { calls: unknown[] } };
                    };
                }).__tearHarness;
                return Boolean(
                    harness && harness.snapshot().handoff.calls.length > previous
                );
            },
            beforeShare
        );
        const reshared = (await readExchange(page)).handoff.last?.data.text;
        assert.equal(reshared, copied);
    } finally {
        await devices.close();
    }
});

test("same-tab Hider question hash flushes the latest pending Snapshot and direct Hider links never mount Seeker persistence", { timeout: 60_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: POINT },
        },
    });
    try {
        const page = devices.seeker.page;
        await askRadarReady(page);
        await page.getByTestId("radar-save-pending").click();
        await page.getByTestId("nav-clues").click();
        await page.getByTestId("pending-row").first().waitFor();
        assert.equal(await page.getByTestId("pending-row").count(), 1, "the set-aside question is visible before the debounce");
        const pendingId = await page
            .getByTestId("pending-row")
            .first()
            .getAttribute("data-pending-id");
        assert.ok(pendingId);

        const hiderHash = new URL(
            questionLink(createRadarQuestion("route-flush-ref"))
        ).hash;
        await page.evaluate((hash) => {
            window.location.hash = hash;
        }, hiderHash);
        await page.locator('[data-testid="hider-question-view"]').waitFor();

        await page.evaluate(() => {
            window.location.hash = "";
        });
        await page.getByTestId("pending-indicator").waitFor({ timeout: 5_000 });
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "1"
        );
        await page.getByTestId("nav-clues").click();
        await page.getByTestId("pending-row").first().waitFor();
        assert.equal(
            await page.getByTestId("pending-row").first().getAttribute("data-pending-id"),
            pendingId,
            "the exact awaiting question survived the route transition"
        );
    } finally {
        await devices.close();
    }

    const direct = await launchPage({
        url: questionLink(createRadarQuestion("direct-hider-route-ref")),
        geolocation: { mode: "denied" },
    });
    try {
        await direct.page.locator('[data-testid="hider-question-view"]').waitFor();
        assert.equal(
            await direct.page.evaluate(() => localStorage.getItem("jetlag-helper-state")),
            null,
            "a direct Hider link does not mount Seeker game persistence"
        );
    } finally {
        await direct.context.close();
        await direct.browser.close();
    }
});

test("same-tab malformed Hider hashes flush the latest pending Snapshot and direct unreadable links never touch Seeker persistence", { timeout: 60_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: POINT },
        },
    });
    try {
        const page = devices.seeker.page;
        await askRadarReady(page);
        await page.getByTestId("radar-save-pending").click();
        await page.getByTestId("nav-clues").click();
        await page.getByTestId("pending-row").first().waitFor();
        const pendingId = await page
            .getByTestId("pending-row")
            .first()
            .getAttribute("data-pending-id");
        assert.ok(pendingId);

        await page.evaluate(() => {
            window.location.hash = "#question=broken-payload";
        });
        await page.locator('[data-testid="hider-invalid-link"]').waitFor();

        await page.evaluate(() => {
            window.location.hash = "";
        });
        await page.getByTestId("pending-indicator").waitFor({ timeout: 5_000 });
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "1"
        );
        await page.getByTestId("nav-clues").click();
        await page.getByTestId("pending-row").first().waitFor();
        assert.equal(
            await page.getByTestId("pending-row").first().getAttribute("data-pending-id"),
            pendingId,
            "the exact awaiting question survived the unreadable Hider route"
        );
    } finally {
        await devices.close();
    }

    const direct = await launchPage({ geolocation: { mode: "denied" } });
    try {
        // Clear at document start and force a full document load via the query
        // so the malformed route is the first app mount, not a hashchange.
        await direct.context.addInitScript(() => {
            try {
                localStorage.clear();
            } catch {
                // about:blank has no storage origin.
            }
        });
        await direct.page.goto(
            deployedUrl("/jetlag-helper/?direct=1#question=broken-payload").href
        );
        await direct.page.locator('[data-testid="hider-invalid-link"]').waitFor();
        assert.equal(
            await direct.page.locator('[data-testid="nav-bar"]').count(),
            0
        );
        assert.equal(
            await direct.page.evaluate(() => localStorage.getItem("jetlag-helper-state")),
            null,
            "a direct unreadable Hider link does not mount Seeker game persistence"
        );
    } finally {
        await direct.context.close();
        await direct.browser.close();
    }
});

test("a Matching correction survives reviewing and recording an unrelated reply, Undo, and a reply for its original", { timeout: 75_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fixed", point: POINT },
        },
    });
    try {
        const page = devices.seeker.page;
        await askRadarReady(page);
        await page.getByTestId("guided-share-toggle").click();
        await page.getByTestId("text-handoff-share").click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        const radarMessage = (await readExchange(page)).handoff.last?.data.text ?? "";
        const radarParsed = parseQuestionLink(findDeployedLinks(radarMessage)[0] ?? "");
        assert.equal(radarParsed.ok, true);
        if (!radarParsed.ok) return;
        const radarRef = radarParsed.link.reference;

        await page.getByTestId("pending-panel-close").click();
        await page.getByTestId("nav-ask").click();
        await advance(page);
        await page.getByTestId("ask-panel").waitFor();
        await page.getByTestId("ask-matching").click();
        await advance(page);
        await page
            .locator('[data-testid="matching-category"][data-category="6"]')
            .click();
        await page.getByTestId("matching-selection-name").waitFor();
        await confirmMatchingSelection(page);
        await openSharingFromPreview(page);
        await page.getByTestId("text-handoff-share").click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        const matchingMessage = (await readExchange(page)).handoff.last?.data.text ?? "";
        const matchingParsed = parseQuestionLink(findDeployedLinks(matchingMessage)[0] ?? "");
        assert.equal(matchingParsed.ok, true);
        if (!matchingParsed.ok) return;
        const matchingRef = matchingParsed.link.reference;

        // Start correcting the Matching awaiting question.
        await page.getByTestId("pending-panel-close").click();
        await page.getByTestId("nav-clues").click();
        await advance(page);
        await page.getByTestId("pending-row").nth(1).waitFor();
        await page.getByTestId("pending-open").nth(1).click();
        await advance(page);
        await page.getByTestId("pending-panel").waitFor();
        await page.getByTestId("pending-correct").click();
        await advance(page);
        const matchingPanel = page.getByTestId("matching-panel");
        await matchingPanel.waitFor();
        await page
            .locator('[data-testid="matching-panel"][data-guided-step="category"]')
            .waitFor();
        await page
            .locator('[data-testid="matching-category"][aria-pressed="true"]')
            .click();
        await advance(page);
        await page.getByTestId("matching-selection-name").waitFor();
        const selectionName = await page.getByTestId("matching-selection-name").innerText();
        const selectionKey = await matchingPanel.getAttribute("data-selection");
        await confirmMatchingSelection(page);
        await waitEnabled(page, "matching-replace-pending");

        const reachMatchingCorrectionPreview = async () => {
            let step = await matchingPanel.getAttribute("data-guided-step");
            if (step === "category") {
                await page
                    .locator('[data-testid="matching-category"][aria-pressed="true"]')
                    .click();
                await advance(page);
                await page
                    .locator('[data-testid="matching-panel"][data-guided-step="selection"]')
                    .waitFor();
                step = await matchingPanel.getAttribute("data-guided-step");
            }
            if (step === "selection") {
                await page.getByTestId("matching-selection-name").waitFor();
                assert.equal(
                    await page.getByTestId("matching-selection-name").innerText(),
                    selectionName,
                    "correction keeps its selected landmark"
                );
                await confirmMatchingSelection(page);
            }
            await page
                .locator('[data-testid="matching-panel"][data-guided-step="preview"]')
                .waitFor();
        };

        const assertCorrectionIntact = async (label: string) => {
            assert.equal(
                await page.getByTestId("clue-panel-body").getAttribute("data-panel-view"),
                "matching",
                label
            );
            assert.equal(await matchingPanel.getAttribute("data-category"), "6", label);
            await reachMatchingCorrectionPreview();
            assert.equal(await matchingPanel.getAttribute("data-category"), "6", label);
            assert.equal(
                await matchingPanel.getAttribute("data-selection"),
                selectionKey,
                label
            );
            assert.equal(await page.getByTestId("matching-replace-pending").isVisible(), true, label);
            assert.equal(await page.getByTestId("matching-replace-pending").isEnabled(), true, label);
        };

        const radarAnswerHash = new URL(
            deployedUrl(buildAnswerLink({ reference: radarRef, answer: "keep" }))
        ).hash;
        await page.evaluate((hash) => {
            window.location.hash = hash;
        }, radarAnswerHash);
        await page.getByTestId("answer-review-panel").waitFor();
        assert.equal(
            await page.getByTestId("answer-review-panel").getAttribute("data-review-status"),
            "ready"
        );
        await page.getByTestId("answer-review-dismiss").click();
        await page.getByTestId("answer-review-panel").waitFor({ state: "detached" });
        await assertCorrectionIntact("dismissing review keeps the Matching correction open");

        await page.evaluate((hash) => {
            window.location.hash = hash;
        }, radarAnswerHash);
        await page.getByTestId("answer-review-record").click();
        await advance(page);
        await page.getByTestId("answer-summary").waitFor();
        await assertCorrectionIntact("recording an unrelated reply keeps the Matching correction open");
        assert.equal(
            await page.getByTestId("answer-summary").getAttribute("data-answer"),
            "keep"
        );

        await page.getByTestId("answer-summary-undo").click();
        await advance(page);
        await page.getByTestId("answer-summary").waitFor({ state: "detached" });
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "2",
            "Undo restores the unrelated pending question"
        );
        await assertCorrectionIntact("Undo leaves the Matching correction open");

        // A reply for the original question while its correction is open stays
        // undoable, then Replace keeps the recorded clue and opens its editor.
        const matchingAnswerHash = new URL(
            deployedUrl(buildAnswerLink({ reference: matchingRef, answer: "keep" }))
        ).hash;
        await page.evaluate((hash) => {
            window.location.hash = hash;
        }, matchingAnswerHash);
        await page.getByTestId("answer-review-record").click();
        await advance(page);
        await page.getByTestId("answer-summary").waitFor();
        await assertCorrectionIntact("recording the original reply keeps the correction draft open");
        await page.getByTestId("answer-summary-undo").click();
        await advance(page);
        assert.equal(
            await page.getByTestId("pending-indicator").getAttribute("data-pending-count"),
            "2"
        );
        await assertCorrectionIntact("Undo of the original reply restores the draft");

        await page.evaluate((hash) => {
            window.location.hash = hash;
        }, matchingAnswerHash);
        await page.getByTestId("answer-review-record").click();
        await advance(page);
        await page.getByTestId("answer-summary").waitFor();
        await reachMatchingCorrectionPreview();
        await page.getByTestId("matching-replace-pending").click();
        await advance(page);
        await page.getByTestId("panel-notice").filter({ hasText: "already answered" }).waitFor();
        await page
            .locator('[data-testid="clue-panel-body"][data-panel-view="matching"]')
            .waitFor();
        assert.equal(await page.getByTestId("pending-indicator").getAttribute("data-pending-count"), "1");
        assert.match(await page.getByTestId("nav-clues").innerText(), /Clues\s*1/);
        assert.equal(
            await page.getByTestId("answer-summary").getAttribute("data-answer"),
            "keep"
        );
    } finally {
        await devices.close();
    }
});
