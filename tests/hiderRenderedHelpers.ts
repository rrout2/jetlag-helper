import assert from "node:assert/strict";
import type { Page } from "playwright-core";

import {
    parseAnswerLink,
    type QuestionAnswer,
} from "../src/utils/shareLinks.ts";
import {
    DEPLOYED_BASE_PATH,
    MAP_URL,
    configureGeolocation,
    findDeployedLinks,
    readExchange,
    type ExchangeSnapshot,
    type GeoPoint,
} from "./exchangeHarness.ts";

export function parseCoords(text: string): { latitude: number; longitude: number } {
    const [latitude, longitude] = text.split(",").map((value) => Number(value.trim()));
    assert.ok(Number.isFinite(latitude) && Number.isFinite(longitude), text);
    return { latitude, longitude };
}

export async function waitForPinState(
    page: Page,
    state: "candidate" | "confirmed" | "denied" | "locating" | "none" | "unavailable"
): Promise<void> {
    await page.locator(
        `[data-testid="hider-question-view"][data-pin-state="${state}"]`
    ).waitFor();
}

/** Expand a collapsed details disclosure before reading its contents. */
export async function revealDetails(page: Page, testId: string): Promise<void> {
    const details = page.locator(`[data-testid="${testId}"]`).first();
    await details.waitFor({ state: "attached" });
    const open = await details.evaluate((node) =>
        node instanceof HTMLDetailsElement ? node.open : false
    );
    if (!open) {
        await details.locator("summary").first().click();
    }
}

/** Read the collapsed private-pin coordinates after opening their details. */
export async function readPinCoords(page: Page): Promise<string> {
    await revealDetails(page, "hider-location-details");
    return page.locator('[data-testid="hider-pin-coords"]').innerText();
}

export async function confirmPinCandidate(page: Page): Promise<void> {
    await page.locator('[data-testid="hider-confirm-pin"]').click();
    await waitForPinState(page, "confirmed");
}

export async function clearPin(page: Page): Promise<void> {
    await page.locator('[data-testid="hider-clear-pin"]').click();
    await waitForPinState(page, "none");
}

export async function placeFreshDevicePin(
    page: Page,
    point: GeoPoint
): Promise<void> {
    const status = page.locator('[data-testid="hider-pin-status"]');
    if (await status.count()) {
        const state = await status.getAttribute("data-pin-state");
        if (state === "confirmed") {
            await clearPin(page);
        } else if (state !== "none") {
            await page.locator('[data-testid="hider-cancel-pin"]').click();
            await waitForPinState(page, "none");
        }
    }
    await configureGeolocation(page, { mode: "fresh", point });
    await page.locator('[data-testid="hider-set-pin"]').click();
    await waitForPinState(page, "candidate");
    await confirmPinCandidate(page);
}

export async function waitForExchange(
    page: Page,
    predicate: (snapshot: ExchangeSnapshot) => boolean,
    label: string
): Promise<ExchangeSnapshot> {
    for (let attempt = 0; attempt < 80; attempt++) {
        const snapshot = await readExchange(page);
        if (predicate(snapshot)) return snapshot;
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail(`Timed out waiting for exchange ${label}.`);
}

export function decodeAnswerMessage(message: string): {
    link: string;
    payload: Record<string, unknown>;
} {
    const links = findDeployedLinks(message);
    assert.equal(links.length, 1, "message contains one deployed-base link");
    const link = links[0];
    assert.equal(
        link.startsWith(`${MAP_URL.origin}${DEPLOYED_BASE_PATH}#answer=`),
        true,
        "default outgoing answer links are absolute under the deployed base"
    );
    const parsed = parseAnswerLink(link);
    assert.equal(parsed.ok, true, "answer link parses");
    if (!parsed.ok) throw new Error("unreachable");
    const url = new URL(link, MAP_URL);
    assert.equal(url.search, "");
    const fragment = url.hash.slice(1);
    assert.equal(fragment.startsWith("answer="), true);
    const payload = JSON.parse(
        Buffer.from(fragment.slice("answer=".length), "base64url").toString("utf8")
    ) as Record<string, unknown>;
    return { link, payload };
}

export function assertAnswerPayload(
    message: string,
    expected: { reference: string; answer: QuestionAnswer }
): Record<string, unknown> {
    const { payload } = decodeAnswerMessage(message);
    assert.deepEqual(payload, {
        version: 1,
        reference: expected.reference,
        answer: expected.answer,
    });
    return payload;
}

export function assertNoPrivateText(message: string, forbidden: readonly string[]): void {
    for (const token of forbidden) {
        assert.equal(
            message.includes(token),
            false,
            `outgoing message must not contain private value "${token}"`
        );
    }
}

export async function confirmAndCaptureMessage(
    page: Page,
    answer: "keep" | "exclude",
    reference: string
): Promise<string> {
    const option = page.locator(`[data-testid="hider-answer-${answer}"]`);
    if (await option.count()) {
        await option.click();
    }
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
    assert.deepEqual(assertAnswerPayload(message, { reference, answer }), {
        version: 1,
        reference,
        answer,
    });
    return message;
}

export function assertEqualAnswerPayload(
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
