import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";

import { advance } from "./seekerRenderedHelpers.ts";
import { launchPage } from "./thermometerHost.ts";

const CENTER = { latitude: 37.7749, longitude: -122.4194 };
const STATE_KEY = "jetlag-helper-state";
const ARCHIVES_KEY = "jetlag-helper-archives";

function radarClue(id: string, label: string, answeredAt: string) {
    return {
        id,
        kind: "radar" as const,
        label,
        answer: "keep" as const,
        enabled: true,
        center: { longitude: -122.43, latitude: 37.76 },
        radiusMiles: 0.5,
        answeredAt,
    };
}

function activeGame() {
    return {
        version: 2,
        clues: [
            radarClue("clue-keep-a", "First radar", "2026-01-01T00:01:00.000Z"),
            radarClue("clue-keep-b", "Second radar", "2026-01-01T00:02:00.000Z"),
        ],
        pendingQuestions: [],
    };
}

function pastGame(id: string, startedAt: string, clueCount: number) {
    return {
        id,
        archivedAt: startedAt,
        startedAt,
        clueCount,
        remainingFraction: 0.5,
        game: {
            version: 2,
            clues: Array.from({ length: clueCount }, (_, index) => ({
                id: `${id}-clue-${index}`,
                kind: "radar",
                label: `Archived radar ${index + 1}`,
                answer: "keep",
            })),
        },
    };
}

async function seedApp(page: Page, state: unknown, archives?: unknown) {
    await page.context().addInitScript(
        ({ gameState, savedArchives, stateKey, archivesKey }) => {
            if (sessionStorage.getItem("__delete-confirmation-seeded")) return;
            localStorage.setItem(stateKey, JSON.stringify(gameState));
            if (savedArchives) {
                localStorage.setItem(archivesKey, JSON.stringify(savedArchives));
            }
            sessionStorage.setItem("__delete-confirmation-seeded", "1");
        },
        { gameState: state, savedArchives: archives, stateKey: STATE_KEY, archivesKey: ARCHIVES_KEY }
    );
    await page.reload();
    await page.locator(".mapboxgl-canvas").waitFor();
    await advance(page);
}

async function storedClues(page: Page) {
    return page.evaluate((key) => {
        const raw = localStorage.getItem(key);
        return raw
            ? (JSON.parse(raw) as { clues: Array<{ id: string }> }).clues
            : [];
    }, STATE_KEY);
}

async function storedArchiveIds(page: Page): Promise<string[]> {
    return page.evaluate((key) => {
        const raw = localStorage.getItem(key);
        return raw
            ? (JSON.parse(raw) as Array<{ id: string }>).map(({ id }) => id)
            : [];
    }, ARCHIVES_KEY);
}

test("removing a clue asks for confirmation before deleting it", { timeout: 60_000 }, async () => {
    const device = await launchPage({
        viewport: { width: 390, height: 844 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        await seedApp(page, activeGame());
        await page.getByTestId("nav-clues").click();
        await advance(page);
        const newestRow = page.getByTestId("clue-row").first();
        await newestRow.waitFor();
        await newestRow.getByTestId("clue-expand").click();
        await newestRow.getByTestId("clue-remove").click();

        const dialog = page.getByTestId("clue-remove-dialog");
        await dialog.waitFor();
        const confirm = page.getByTestId("clue-remove-confirm");
        const cancel = page.getByTestId("clue-remove-cancel");
        assert.match(await dialog.innerText(), /Remove clue\?/);
        assert.match(await dialog.innerText(), /Removes Second radar from this game\./);
        assert.equal(await page.getByTestId("clue-row").count(), 2);
        assert.equal((await storedClues(page)).length, 2);
        const buttonHeights = await page.evaluate(() => [
            document.querySelector('[data-testid="clue-remove-cancel"]')?.getBoundingClientRect().height ?? 0,
            document.querySelector('[data-testid="clue-remove-confirm"]')?.getBoundingClientRect().height ?? 0,
        ]);
        assert.equal(buttonHeights.every((height) => height >= 44), true);

        await cancel.click();
        await confirm.waitFor({ state: "detached" });
        assert.equal(await page.getByTestId("clue-row").count(), 2);
        assert.equal((await storedClues(page)).length, 2);
        assert.equal(await page.getByTestId("clue-remove-dialog").count(), 0);

        await newestRow.getByTestId("clue-remove").click();
        await confirm.waitFor();
        await confirm.click();
        await confirm.waitFor({ state: "detached" });
        await advance(page);
        assert.equal(await page.getByTestId("clue-row").count(), 1);
        assert.deepEqual(
            (await storedClues(page)).map(({ id }) => id),
            ["clue-keep-a"]
        );
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("deleting a past game asks for confirmation and keeps the active game", {
    timeout: 60_000,
}, async () => {
    const device = await launchPage({
        viewport: { width: 390, height: 844 },
        geolocation: { mode: "fixed", point: CENTER },
    });
    const page = device.page;
    try {
        const archives = [
            pastGame("archive-newer", "2026-01-02T12:00:00.000Z", 2),
            pastGame("archive-older", "2026-01-01T12:00:00.000Z", 1),
        ];
        await seedApp(page, activeGame(), archives);
        await page.getByRole("button", { name: "Map settings" }).click();
        await page.getByTestId("settings-panel").waitFor();
        assert.equal(await page.getByTestId("archive-row").count(), 2);

        const firstRow = page.getByTestId("archive-row").first();
        const deletedId = await firstRow.getAttribute("data-archive-id");
        assert.equal(deletedId, "archive-newer");
        await firstRow.getByTestId("archive-delete").click();

        const dialog = page.getByTestId("archive-delete-dialog");
        await dialog.waitFor();
        const confirm = page.getByTestId("archive-delete-confirm");
        const cancel = page.getByTestId("archive-delete-cancel");
        assert.match(await dialog.innerText(), /Delete past game\?/);
        assert.match(
            await dialog.innerText(),
            /Deletes the past game from .* with 2 clues\. This cannot be undone\./
        );
        assert.equal(await page.getByTestId("archive-row").count(), 2);
        assert.deepEqual(await storedArchiveIds(page), ["archive-newer", "archive-older"]);

        await cancel.click();
        await confirm.waitFor({ state: "detached" });
        assert.equal(await page.getByTestId("archive-row").count(), 2);
        assert.deepEqual(await storedArchiveIds(page), ["archive-newer", "archive-older"]);

        await firstRow.getByTestId("archive-delete").click();
        await confirm.waitFor();
        await confirm.click();
        await confirm.waitFor({ state: "detached" });
        assert.equal(await page.getByTestId("archive-row").count(), 1);
        assert.deepEqual(await storedArchiveIds(page), ["archive-older"]);
        assert.equal(await page.getByTestId("settings-panel").isVisible(), true);
        assert.equal((await storedClues(page)).length, 2);
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
