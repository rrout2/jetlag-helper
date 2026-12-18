import assert from "node:assert/strict";
import test from "node:test";

import {
    AQUARIUMS,
    AQUARIUM_OF_THE_BAY,
    CAL_ACADEMY_AQUARIUM,
} from "../src/consts/coordinates.ts";
import { MapStatus } from "../src/consts/mapLayers.ts";
import { HIDER_LOCATION_STORAGE_KEY } from "../src/utils/hiderLocation.ts";
import { landmarkSourceKey } from "../src/utils/landmarkMatching.ts";
import { captureMatchingRevision } from "../src/utils/matchingAssistance.ts";
import { buildQuestionLink } from "../src/utils/shareLinks.ts";
import { MAP_URL, launchPage, type RenderedDevice } from "./thermometerHost.ts";

const THERMOMETER_QUESTION = {
    kind: "thermometer" as const,
    start: { latitude: 37.78140, longitude: -122.40758 },
    finish: { latitude: 37.75309, longitude: -122.48995 },
};
const THERMOMETER_PIN = { latitude: 37.75525, longitude: -122.46141 };

const THERMOMETER_MARKERS = [
    '[data-testid="hider-thermometer-start"]',
    '[data-testid="hider-thermometer-finish"]',
    '[data-testid="hider-pin"]',
];

const MATCHING_MARKERS = [
    '[data-testid="hider-landmark-marker"][data-landmark-name="California Academy of Sciences"]',
    '[data-testid="hider-landmark-marker"][data-landmark-name="Aquarium of the Bay"]',
    '[data-testid="hider-pin"]',
];

type Rect = {
    left: number;
    top: number;
    right: number;
    bottom: number;
};

type FramingSnapshot = {
    viewport: { width: number; height: number };
    panel: Rect | null;
    features: Record<string, Rect | null>;
};

function thermometerLink(reference: string) {
    return buildQuestionLink(
        { reference, question: THERMOMETER_QUESTION },
        { baseUrl: "/jetlag-helper/" }
    );
}

function matchingLink(reference: string) {
    const category = MapStatus.AQUARIUM;
    return buildQuestionLink(
        {
            reference,
            question: {
                kind: "matching",
                category,
                selection: {
                    type: "landmark",
                    id: landmarkSourceKey(category, AQUARIUM_OF_THE_BAY),
                    name: "Aquarium of the Bay",
                },
                revision: captureMatchingRevision(category, AQUARIUMS),
            },
        },
        { baseUrl: "/jetlag-helper/" }
    );
}

async function openHiderRoute({
    link,
    pin,
    viewport,
    geolocation = { mode: "fixed", point: pin ?? undefined },
    emulation = {},
}: {
    link: string;
    pin?: { latitude: number; longitude: number };
    viewport: { width: number; height: number };
    geolocation?:
        | { mode: "fixed" | "denied" | "delayed"; point?: { latitude: number; longitude: number } };
    emulation?: {
        isMobile?: boolean;
        hasTouch?: boolean;
        reducedMotion?: "reduce" | "no-preference";
    };
}): Promise<RenderedDevice> {
    const device = await launchPage({
        url: MAP_URL.href,
        viewport,
        geolocation: pin && geolocation.mode !== "denied"
            ? { ...geolocation, point: pin }
            : geolocation,
        ...emulation,
    });
    const { page } = device;
    if (pin) {
        await page.evaluate(
            ([key, value]) => localStorage.setItem(key, JSON.stringify(value)),
            [HIDER_LOCATION_STORAGE_KEY, pin]
        );
    }
    await device.openUrl(link);
    await page.locator('[data-testid="hider-question-view"]').waitFor();
    return device;
}

async function readFramingSnapshot(
    page: RenderedDevice["page"],
    selectors: readonly string[]
): Promise<FramingSnapshot> {
    return page.evaluate((selectors) => {
        const rectOf = (element: Element | null): Rect | null => {
            if (!element) return null;
            const boxes = [element, ...element.querySelectorAll("*")]
                .map((node) => node.getBoundingClientRect())
                .filter((rect) => rect.width > 0 && rect.height > 0);
            if (boxes.length === 0) return null;
            return {
                left: Math.min(...boxes.map((rect) => rect.left)),
                top: Math.min(...boxes.map((rect) => rect.top)),
                right: Math.max(...boxes.map((rect) => rect.right)),
                bottom: Math.max(...boxes.map((rect) => rect.bottom)),
            };
        };
        const panel = rectOf(document.querySelector('[data-panel-view="hider"]'));
        const features: Record<string, Rect | null> = {};
        for (const selector of selectors) {
            features[selector] = rectOf(document.querySelector(selector));
        }
        return {
            viewport: { width: innerWidth, height: innerHeight },
            panel,
            features,
        };
    }, [...selectors]);
}

function isVisibleInMap(
    snapshot: FramingSnapshot,
    selector: string,
    side: "above" | "beside"
): boolean {
    const box = snapshot.features[selector];
    if (!box || !snapshot.panel) return false;
    const { width, height } = snapshot.viewport;
    const insideViewport =
        box.left >= -0.5 &&
        box.top >= -0.5 &&
        box.right <= width + 0.5 &&
        box.bottom <= height + 0.5;
    if (!insideViewport) return false;
    return side === "above"
        ? box.bottom <= snapshot.panel.top + 0.5
        : box.left >= snapshot.panel.right - 0.5;
}

async function waitForFramed(
    page: RenderedDevice["page"],
    selectors: readonly string[],
    side: "above" | "beside",
    timeoutMs = 5_000
): Promise<FramingSnapshot> {
    const deadline = Date.now() + timeoutMs;
    let snapshot = await readFramingSnapshot(page, selectors);
    while (Date.now() < deadline) {
        if (selectors.every((selector) => isVisibleInMap(snapshot, selector, side))) {
            return snapshot;
        }
        await page.waitForTimeout(100);
        snapshot = await readFramingSnapshot(page, selectors);
    }
    throw new Error(
        `Expected ${selectors.join(", ")} to render ${side} the panel in the visible map: ` +
            JSON.stringify(snapshot)
    );
}

test("phone Thermometer framing shows both endpoints and the confirmed pin above the sheet", {
    timeout: 45_000,
}, async () => {
    const device = await openHiderRoute({
        link: thermometerLink("thermometer-phone-framing"),
        pin: THERMOMETER_PIN,
        viewport: { width: 390, height: 844 },
    });
    const { page } = device;
    try {
        await waitForFramed(page, THERMOMETER_MARKERS, "above");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("phone Matching framing shows both aquariums and the confirmed pin above the sheet", {
    timeout: 45_000,
}, async () => {
    const device = await openHiderRoute({
        link: matchingLink("matching-phone-framing"),
        pin: CAL_ACADEMY_AQUARIUM,
        viewport: { width: 390, height: 844 },
    });
    const { page } = device;
    try {
        await waitForFramed(page, MATCHING_MARKERS, "above");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("phone framing survives mobile touch reduced-motion emulation and reload", {
    timeout: 45_000,
}, async () => {
    const emulation = {
        isMobile: true,
        hasTouch: true,
        reducedMotion: "reduce" as const,
    };
    const device = await openHiderRoute({
        link: thermometerLink("thermometer-reduced-motion"),
        pin: THERMOMETER_PIN,
        viewport: { width: 390, height: 844 },
        emulation,
    });
    const { page } = device;
    try {
        await waitForFramed(page, THERMOMETER_MARKERS, "above");
        await page.reload();
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        await waitForFramed(page, THERMOMETER_MARKERS, "above");

        await device.openUrl(MAP_URL.href);
        await page.evaluate(
            ([key, value]) => localStorage.setItem(key, JSON.stringify(value)),
            [HIDER_LOCATION_STORAGE_KEY, CAL_ACADEMY_AQUARIUM]
        );
        await device.openUrl(matchingLink("matching-reduced-motion"));
        await page.locator('[data-testid="hider-pin"]').waitFor();
        await waitForFramed(page, MATCHING_MARKERS, "above");
        await page.reload();
        await page.locator('[data-testid="hider-question-view"]').waitFor();
        await page.locator('[data-testid="hider-pin"]').waitFor();
        await waitForFramed(page, MATCHING_MARKERS, "above");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("wide framing sits beside the panel and refits above it when resized to a phone", {
    timeout: 45_000,
}, async () => {
    const device = await openHiderRoute({
        link: thermometerLink("thermometer-resize-framing"),
        pin: THERMOMETER_PIN,
        viewport: { width: 1280, height: 800 },
    });
    const { page } = device;
    try {
        const wide = await waitForFramed(page, THERMOMETER_MARKERS, "beside");
        assert.ok(wide.panel && wide.panel.right < 400, "wide panel leaves the map usable");

        await page.setViewportSize({ width: 390, height: 844 });
        const phone = await waitForFramed(page, THERMOMETER_MARKERS, "above");
        assert.ok(phone.panel && phone.panel.top > 200, "phone sheet leaves map above it");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("a deliberate map pan is not reset when the panel layout changes", {
    timeout: 45_000,
}, async () => {
    const device = await openHiderRoute({
        link: thermometerLink("thermometer-pan-preserved"),
        pin: THERMOMETER_PIN,
        viewport: { width: 390, height: 844 },
    });
    const { page } = device;
    try {
        const framed = await waitForFramed(page, THERMOMETER_MARKERS, "above");
        const pinBefore = framed.features['[data-testid="hider-pin"]'];
        assert.ok(pinBefore, "confirmed pin is rendered");

        await page.mouse.move(195, 200);
        await page.mouse.down();
        await page.mouse.move(120, 160, { steps: 8 });
        await page.mouse.up();
        await page.clock.fastForward(1_000);
        await page.waitForTimeout(150);

        const panned = await readFramingSnapshot(page, ['[data-testid="hider-pin"]']);
        const pinPanned = panned.features['[data-testid="hider-pin"]'];
        assert.ok(pinPanned, "confirmed pin remains rendered after panning");
        const moved =
            Math.hypot(pinPanned.left - pinBefore.left, pinPanned.top - pinBefore.top);
        assert.ok(moved > 20, `deliberate pan moved the map (${moved.toFixed(1)}px)`);

        await page.locator('[data-testid="seeker-panel-collapse"]').click();
        await page.locator('[data-testid="seeker-panel-reopen"]').waitFor();
        await page.waitForTimeout(300);

        const after = await readFramingSnapshot(page, ['[data-testid="hider-pin"]']);
        const pinAfter = after.features['[data-testid="hider-pin"]'];
        assert.ok(pinAfter, "confirmed pin remains rendered after panel change");
        assert.ok(
            Math.hypot(pinAfter.left - pinPanned.left, pinAfter.top - pinPanned.top) <= 2,
            "the user's deliberate pan is preserved"
        );
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});

test("phone crosshair placement stays manual and frames the confirmed pin after confirm", {
    timeout: 45_000,
}, async () => {
    const device = await openHiderRoute({
        link: thermometerLink("thermometer-crosshair-framing"),
        viewport: { width: 390, height: 844 },
        geolocation: { mode: "denied" },
    });
    const { page } = device;
    try {
        await page.locator('[data-testid="hider-crosshair"]').waitFor();
        const initial = await waitForFramed(
            page,
            [
                '[data-testid="hider-thermometer-start"]',
                '[data-testid="hider-thermometer-finish"]',
            ],
            "above"
        );
        const finishBefore = initial.features['[data-testid="hider-thermometer-finish"]'];
        assert.ok(finishBefore, "finish marker is rendered during manual placement");

        await page.mouse.move(195, 200);
        await page.mouse.down();
        await page.mouse.move(140, 170, { steps: 8 });
        await page.mouse.up();
        await page.clock.fastForward(1_000);
        await page.waitForTimeout(150);

        const dragged = await readFramingSnapshot(
            page,
            ['[data-testid="hider-thermometer-finish"]']
        );
        const finishDragged = dragged.features['[data-testid="hider-thermometer-finish"]'];
        assert.ok(finishDragged, "finish marker remains rendered after dragging");
        const moved = Math.hypot(
            finishDragged.left - finishBefore.left,
            finishDragged.top - finishBefore.top
        );
        assert.ok(moved > 20, `crosshair map drag moved the map (${moved.toFixed(1)}px)`);

        await page.locator('[data-testid="hider-confirm-pin"]').click();
        await page.locator('[data-testid="hider-pin-status"][data-pin-state="confirmed"]').waitFor();
        await page.locator('[data-testid="hider-pin"]').waitFor();
        await waitForFramed(page, THERMOMETER_MARKERS, "above");
    } finally {
        await device.context.close();
        await device.browser.close();
    }
});
