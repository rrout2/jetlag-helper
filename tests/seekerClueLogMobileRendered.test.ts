import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";

import { advance } from "./seekerRenderedHelpers.ts";
import { launchPage } from "./thermometerHost.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };
const STATE_KEY = "jetlag-helper-state";
const ARCHIVES_KEY = "jetlag-helper-archives";
const SHEET = '[data-testid="clue-panel-body"]';

function radarClue(
    id: string,
    answer: "keep" | "exclude",
    enabled: boolean,
    center: { longitude: number; latitude: number },
    radiusMiles: number,
    answeredAt: string
) {
    return {
        id,
        kind: "radar" as const,
        label: "Radar",
        answer,
        enabled,
        center,
        radiusMiles,
        answeredAt,
    };
}

function clueLogGame() {
    return {
        version: 2,
        clues: [
            radarClue(
                "clue-off",
                "exclude",
                false,
                { longitude: -122.43, latitude: 37.76 },
                0.5,
                "2026-01-01T00:00:00.000Z"
            ),
            radarClue(
                "clue-keep-a",
                "keep",
                true,
                { longitude: -122.45, latitude: 37.78 },
                0.25,
                "2026-01-01T00:01:00.000Z"
            ),
            radarClue(
                "clue-keep-b",
                "keep",
                true,
                { longitude: -122.4, latitude: 37.73 },
                0.25,
                "2026-01-01T00:02:00.000Z"
            ),
        ],
        pendingQuestions: [],
    };
}

async function seedGame(page: Page, state: unknown, archives?: unknown) {
    await page.context().addInitScript(
        ({ gameState, savedArchives, stateKey, archivesKey }) => {
            if (sessionStorage.getItem("__clue-log-seeded")) return;
            localStorage.setItem(stateKey, JSON.stringify(gameState));
            if (savedArchives) {
                localStorage.setItem(archivesKey, JSON.stringify(savedArchives));
            }
            sessionStorage.setItem("__clue-log-seeded", "1");
        },
        { gameState: state, savedArchives: archives, stateKey: STATE_KEY, archivesKey: ARCHIVES_KEY }
    );
    await page.reload();
    await page.locator(".mapboxgl-canvas").waitFor();
    await advance(page);
}

async function openClueLog(page: Page) {
    await page.getByTestId("nav-clues").click();
    await advance(page);
    await page.getByTestId("clue-row").first().waitFor();
}

async function storedClues(page: Page) {
    return page.evaluate((key) => {
        const raw = localStorage.getItem(key);
        return raw
            ? (JSON.parse(raw) as {
                  clues: Array<{ id: string; answer: string; enabled: boolean; radiusMiles?: number }>;
              }).clues
            : [];
    }, STATE_KEY);
}

async function assertNoPanelOverflow(page: Page) {
    const metrics = await page.evaluate((selector) => {
        const sheet = document.querySelector(selector);
        if (!sheet) return null;
        const bounds = sheet.getBoundingClientRect();
        const overflowing = Array.from(sheet.querySelectorAll("*"))
            .filter((element) => {
                const rect = element.getBoundingClientRect();
                return rect.width > 0 &&
                    (rect.left < bounds.left - 1 || rect.right > bounds.right + 1);
            })
            .map((element) => `${element.tagName}:${element.getAttribute("data-testid") ?? ""}`);
        return {
            documentWidth: document.documentElement.scrollWidth,
            viewportWidth: window.innerWidth,
            sheetScrollWidth: sheet.scrollWidth,
            sheetClientWidth: sheet.clientWidth,
            overflowing,
        };
    }, SHEET);
    assert.ok(metrics, "expected the open clue panel to be rendered");
    assert.equal(metrics.documentWidth <= metrics.viewportWidth, true);
    assert.equal(metrics.sheetScrollWidth <= metrics.sheetClientWidth + 1, true);
    assert.deepEqual(metrics.overflowing, []);
}

test("phone clue rows stay compact and keep secondary actions behind Details", { timeout: 60_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 320, height: 568 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await seedGame(page, clueLogGame());
        await openClueLog(page);
        await assertNoPanelOverflow(page);

        const firstRow = page.getByTestId("clue-row").nth(0);
        const collapsed = await page.evaluate((sheetSelector) => {
            const sheet = document.querySelector(sheetSelector);
            const rows = Array.from(document.querySelectorAll('[data-testid="clue-row"]'));
            return {
                rows: rows.map((row) => {
                    const rect = row.getBoundingClientRect();
                    const visible = (testId: string) => {
                        const element = row.querySelector<HTMLElement>(
                            `[data-testid="${testId}"]`
                        );
                        if (!element) return null;
                        const style = getComputedStyle(element);
                        const bounds = element.getBoundingClientRect();
                        return {
                            width: bounds.width,
                            height: bounds.height,
                            text: element.textContent?.replace(/\s+/g, " ").trim() ?? "",
                            visible: style.display !== "none" &&
                                style.visibility !== "hidden" &&
                                bounds.width > 0 &&
                                bounds.height > 0,
                        };
                    };
                    return {
                        id: row.getAttribute("data-clue-id"),
                        height: rect.height,
                        hasActions: Boolean(row.querySelector('[data-testid="clue-actions"]')),
                        hasRadius: Boolean(row.querySelector('[data-testid="clue-radius"]')),
                        hasRemove: Boolean(row.querySelector('[data-testid="clue-remove"]')),
                        hasEdit: Boolean(row.querySelector('[data-testid="clue-edit"]')),
                        hasEnabled: Boolean(row.querySelector('[data-testid="clue-enabled"]')),
                        label: visible("clue-label"),
                        time: visible("clue-time"),
                        impact: visible("clue-impact"),
                        state: visible("clue-state"),
                        toggle: visible("clue-answer-toggle"),
                        expand: visible("clue-expand"),
                        conflict: visible("clue-conflict-cause"),
                        alsoConflicts: visible("clue-also-conflicts"),
                        details: Boolean(row.querySelector('[data-testid="clue-details"]')),
                    };
                }),
                sheetWidth: sheet?.getBoundingClientRect().width ?? 0,
            };
        }, SHEET);

        assert.equal(collapsed.rows.length, 3);
        assert.equal(collapsed.rows.every((row) => row.label?.visible), true);
        assert.equal(await page.getByTestId("clue-row").getByText(/^radar$/i).count(), 3);
        assert.equal(collapsed.rows.every((row) => row.time?.visible), true);
        assert.equal(collapsed.rows.every((row) => row.impact?.visible), true);
        assert.deepEqual(
            collapsed.rows.map(({ state }) => state?.text),
            ["Enabled", "Enabled", "Disabled"],
            "enabled and disabled rows label their state while collapsed"
        );
        assert.equal(collapsed.rows.every((row) => row.state?.visible), true);
        assert.equal(collapsed.rows.every((row) => row.toggle === null), true);
        assert.deepEqual(
            collapsed.rows.map(({ expand }) => expand?.text),
            ["", "", ""]
        );
        assert.equal(collapsed.rows.every(({ expand }) =>
            expand?.visible && expand.width >= 44 && expand.height >= 44
        ), true, "the chevron keeps a 44px touch target");
        assert.deepEqual(
            collapsed.rows.map(({ conflict }) => conflict?.text ?? null),
            ["No area remains after this clue.", null, null],
            "the conflict cause stays visible on its collapsed row"
        );
        assert.equal(
            collapsed.rows.every((row) =>
                !row.hasActions &&
                !row.hasRadius &&
                !row.hasRemove &&
                !row.hasEdit &&
                !row.hasEnabled &&
                !row.details
            ),
            true,
            "secondary actions and details stay closed until Details is tapped"
        );
        assert.equal(
            collapsed.rows.every((row) => row.height <= (row.conflict || row.alsoConflicts ? 115 : 80)),
            true,
            `collapsed rows should stay compact, got ${collapsed.rows.map(({ height }) => height).join(", ")}`
        );

        const expandButton = firstRow.getByTestId("clue-expand");
        const detailsId = await expandButton.getAttribute("aria-controls");
        assert.ok(detailsId, "Details disclosure names the region it controls");
        assert.equal(await expandButton.getAttribute("aria-expanded"), "false");
        assert.equal(await page.locator(`#${detailsId}`).isVisible(), false);
        await expandButton.click();
        await page.getByTestId("clue-details").waitFor();
        assert.equal(await expandButton.getAttribute("aria-expanded"), "true");
        assert.match(await expandButton.getAttribute("aria-label") ?? "", /^Hide details for /);
        assert.equal(await firstRow.getByTestId("clue-details").getAttribute("id"), detailsId);

        // Reverse the newest answer from inside Details.
        const reverseAnswer = firstRow.getByTestId("clue-details").getByTestId("clue-answer-toggle");
        await reverseAnswer.click();
        await advance(page);
        assert.match(
            await reverseAnswer.getAttribute("aria-label") ?? "",
            /^Answer: Outside\. Reverse to Inside\.$/
        );
        assert.equal(
            (await storedClues(page)).find(({ id }) => id === "clue-keep-b")?.answer,
            "exclude",
            "reversal saves from inside Details"
        );

        const expanded = await page.evaluate(() => {
            const row = document.querySelector('[data-testid="clue-row"]');
            const details = row?.querySelector<HTMLElement>('[data-testid="clue-details"]');
            return {
                height: row?.getBoundingClientRect().height ?? 0,
                detailsText: details?.textContent?.replace(/\s+/g, " ").trim() ?? "",
                actionsInsideDetails: Boolean(
                    details?.querySelector('[data-testid="clue-actions"]')
                ),
                hasRadius: Boolean(row?.querySelector('[data-testid="clue-radius"]')),
                hasEnabled: Boolean(row?.querySelector('[data-testid="clue-enabled"]')),
                hasRemove: Boolean(row?.querySelector('[data-testid="clue-remove"]')),
                hasEdit: Boolean(row?.querySelector('[data-testid="clue-edit"]')),
                inspected: document
                    .querySelector("[data-inspected-clue]")
                    ?.getAttribute("data-inspected-clue") ?? null,
                clueId: row?.getAttribute("data-clue-id") ?? null,
            };
        });
        assert.equal(expanded.height > collapsed.rows[0].height, true);
        assert.equal(expanded.actionsInsideDetails, true);
        assert.equal(expanded.hasRadius, true);
        assert.equal(expanded.hasEnabled, true);
        assert.equal(expanded.hasRemove, true);
        assert.equal(expanded.hasEdit, true);
        assert.equal(expanded.inspected, expanded.clueId, "Details still highlights the clue on the map");
        assert.match(expanded.detailsText, /mi[\s\S]*lat, lng/);
        assert.match(expanded.detailsText, /remaining/);
        assert.equal(
            expanded.detailsText.includes("Radar"),
            false,
            "expanded details do not repeat the row title and kind"
        );
        await assertNoPanelOverflow(page);

        // The switch inside Details saves and updates the visible state.
        await firstRow.getByTestId("clue-enabled").click();
        await advance(page);
        assert.equal(await firstRow.getAttribute("data-enabled"), "false");
        assert.equal(await firstRow.getByTestId("clue-state").innerText(), "Disabled");
        assert.equal(
            (await storedClues(page)).find(({ id }) => id === "clue-keep-b")?.enabled,
            false
        );

        // Closing Details hides the secondary actions again.
        await firstRow.getByTestId("clue-expand").click();
        assert.equal(await firstRow.getByTestId("clue-expand").getAttribute("aria-expanded"), "false");
        assert.match(await expandButton.getAttribute("aria-label") ?? "", /^Show details for /);
        assert.equal(await firstRow.getByTestId("clue-details").count(), 0);
        assert.equal(await firstRow.getByTestId("clue-actions").count(), 0);
        assert.equal(await firstRow.getByTestId("clue-enabled").count(), 0);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("desktop clue rows keep secondary corrections directly reachable", { timeout: 60_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 800, height: 600 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await seedGame(page, clueLogGame());
        await openClueLog(page);
        const firstRow = page.getByTestId("clue-row").first();
        assert.equal(await firstRow.getByTestId("clue-enabled").isVisible(), true);
        assert.equal(await firstRow.getByTestId("clue-remove").isVisible(), true);
        assert.equal(await firstRow.getByTestId("clue-edit").isVisible(), true);
        assert.equal(await firstRow.getByTestId("clue-radius").isVisible(), true);
        assert.equal(await firstRow.getByTestId("clue-details").count(), 0);
        assert.equal(await firstRow.getByTestId("clue-state").innerText(), "Enabled");

        await firstRow.getByTestId("clue-answer-toggle").click();
        await advance(page);
        assert.equal(
            (await storedClues(page)).find(({ id }) => id === "clue-keep-b")?.answer,
            "exclude"
        );
        await firstRow.getByTestId("clue-radius").fill("1.5");
        await firstRow.getByTestId("clue-radius").press("Tab");
        await advance(page);
        assert.equal(
            (await storedClues(page)).find(({ id }) => id === "clue-keep-b")?.radiusMiles,
            1.5
        );
        await firstRow.getByTestId("clue-expand").click();
        const details = page.getByTestId("clue-details");
        await details.waitFor();
        assert.match(await details.innerText(), /1\.5 mi[\s\S]*lat, lng/);
        assert.equal((await details.innerText()).includes("Radar"), false);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("Settings fits a 320px phone even with an expanded past game", { timeout: 60_000 }, async () => {
    const archives = [{
        id: "archive-1",
        archivedAt: "2026-01-01T00:00:00.000Z",
        startedAt: "2026-01-01T00:00:00.000Z",
        clueCount: 1,
        remainingFraction: 0.5,
        game: {
            version: 2,
            clues: [{
                id: "archived-clue",
                kind: "radar",
                label: "A deliberately long landmark name that must wrap inside the phone settings sheet",
                answer: "keep",
            }],
        },
    }];
    const device = await launchPage({
        viewport: { width: 320, height: 568 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await seedGame(page, clueLogGame(), archives);
        await page.getByRole("button", { name: "Map settings" }).click();
        await page.getByTestId("settings-panel").waitFor();
        await page.getByTestId("archive-view").click();
        await page.getByTestId("archive-details").waitFor();

        const metrics = await page.evaluate(() => {
            const content = document.querySelector('[data-testid="settings-panel"]');
            const paper = content?.parentElement;
            if (!content || !paper) return null;
            const paperRect = paper.getBoundingClientRect();
            const overflowing = Array.from(paper.querySelectorAll("*"))
                .filter((element) => {
                    const style = getComputedStyle(element);
                    if (style.display === "none" || style.visibility === "hidden" ||
                        style.opacity === "0") {
                        return false;
                    }
                    const rect = element.getBoundingClientRect();
                    return rect.width > 0 &&
                        (rect.left < paperRect.left - 1 || rect.right > paperRect.right + 1);
                })
                .map((element) => `${element.tagName}:${element.getAttribute("data-testid") ?? ""}`);
            const buttons = Array.from(paper.querySelectorAll("button")).map((button) => {
                const rect = button.getBoundingClientRect();
                return {
                    testId: button.getAttribute("data-testid"),
                    inside: rect.left >= paperRect.left - 1 && rect.right <= paperRect.right + 1,
                };
            });
            return {
                viewportWidth: window.innerWidth,
                documentWidth: document.documentElement.scrollWidth,
                paper: {
                    left: paperRect.left,
                    right: paperRect.right,
                    width: paperRect.width,
                    scrollWidth: paper.scrollWidth,
                    clientWidth: paper.clientWidth,
                },
                contentWidth: content.getBoundingClientRect().width,
                contentScrollWidth: content.scrollWidth,
                contentClientWidth: content.clientWidth,
                overflowing,
                buttons,
            };
        });
        assert.ok(metrics, "expected settings to be rendered");
        assert.equal(metrics.documentWidth <= metrics.viewportWidth, true);
        assert.equal(metrics.paper.left >= 0, true, `left ${metrics.paper.left}`);
        assert.equal(metrics.paper.right <= metrics.viewportWidth, true, `right ${metrics.paper.right}`);
        assert.equal(metrics.paper.width <= 320, true);
        assert.equal(metrics.paper.scrollWidth <= metrics.paper.clientWidth + 1, true);
        assert.equal(metrics.contentScrollWidth <= metrics.contentClientWidth + 1, true);
        assert.deepEqual(metrics.overflowing, []);
        assert.equal(metrics.buttons.length > 0, true);
        assert.equal(metrics.buttons.every(({ inside }) => inside), true);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
