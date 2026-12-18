import assert from "node:assert/strict";
import type { Page } from "playwright-core";

import { AQUARIUMS, HOSPITALS } from "../src/consts/coordinates.ts";
import { MapStatus } from "../src/consts/mapLayers.ts";
import { landmarkSourceKey } from "../src/utils/landmarkMatching.ts";
import type { MatchingDistrictsInput } from "../src/utils/matchingData.ts";
import {
    captureDistrictMatchingRevision,
    captureLandmarkMatchingRevision,
} from "../src/utils/matchingRevision.ts";
import {
    buildQuestionLink,
    parseAnswerLink,
    type FinalizedQuestion,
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

export const TIE_POINT: GeoPoint = {
    latitude: 37.789000000033994,
    longitude: -122.43775372747716,
};

export const DISTRICT_PIN_ONE: GeoPoint = {
    latitude: 37.78,
    longitude: -122.43,
};
export const DISTRICT_PIN_TWO: GeoPoint = {
    latitude: 37.78,
    longitude: -122.41,
};
export const DISTRICT_SHARED_EDGE: GeoPoint = {
    latitude: 37.78,
    longitude: -122.42,
};
export const DISTRICT_OUTSIDE: GeoPoint = {
    latitude: 37.7,
    longitude: -122.3,
};

export const HOSPITAL_REVISION = captureLandmarkMatchingRevision(
    MapStatus.HOSPITALS,
    HOSPITALS
) as string;
export const AQUARIUM_REVISION = captureLandmarkMatchingRevision(
    MapStatus.AQUARIUM,
    AQUARIUMS
) as string;

export const CHINESE_HOSPITAL = HOSPITALS[0];
export const CHINESE_HOSPITAL_PIN: GeoPoint = {
    latitude: CHINESE_HOSPITAL.latitude,
    longitude: CHINESE_HOSPITAL.longitude,
};

export const OTHER_HOSPITAL = HOSPITALS[2];

export function createRadarQuestion(
    reference: string,
    center: GeoPoint = { latitude: 37.7749, longitude: -122.4194 },
    radiusMiles = 0.5
): FinalizedQuestion {
    return {
        reference,
        question: { kind: "radar", center, radiusMiles },
    };
}

export function landmarkMatchingQuestion(
    reference: string,
    options: {
        category?: typeof MapStatus.HOSPITALS | typeof MapStatus.AQUARIUM;
        landmark?: { longitude: number; latitude: number; name?: string };
        id?: string;
        name?: string;
        revision?: string | null;
    } = {}
): FinalizedQuestion {
    const category = options.category ?? MapStatus.HOSPITALS;
    const landmark = options.landmark ?? CHINESE_HOSPITAL;
    const key = options.id ?? landmarkSourceKey(category, landmark);
    return {
        reference,
        question: {
            kind: "matching",
            category,
            selection: {
                type: "landmark",
                id: key,
                name: options.name ?? landmark.name ?? "Landmark",
            },
            revision: options.revision === undefined
                ? category === MapStatus.AQUARIUM
                    ? AQUARIUM_REVISION
                    : HOSPITAL_REVISION
                : options.revision,
        },
    };
}

export function districtMatchingQuestion(
    reference: string,
    revision: string | null,
    districtNumber = 1,
    name = `District ${districtNumber}`
): FinalizedQuestion {
    return {
        reference,
        question: {
            kind: "matching",
            category: MapStatus.SUPERVISOR_DISTRICTS,
            selection: {
                type: "district",
                id: `district-${districtNumber}`,
                name,
            },
            revision,
        },
    };
}

export function createThermometerQuestion(
    reference: string,
    options: {
        start?: GeoPoint;
        finish?: GeoPoint;
    } = {}
): FinalizedQuestion {
    return {
        reference,
        question: {
            kind: "thermometer",
            start: options.start ?? { latitude: 37.76, longitude: -122.46 },
            finish: options.finish ?? { latitude: 37.76, longitude: -122.40 },
        },
    };
}

export function questionLink(finalized: FinalizedQuestion): string {
    return buildQuestionLink(finalized, { baseUrl: MAP_URL.href });
}

export async function openQuestion(
    device: { openUrl(url: string | URL): Promise<URL>; page: Page },
    finalized: FinalizedQuestion
): Promise<string> {
    const link = questionLink(finalized);
    await device.openUrl(link);
    await device.page.locator(
        `[data-testid="hider-question-view"][data-reference="${finalized.reference}"]`
    ).waitFor();
    return link;
}

export async function waitForPinState(
    page: Page,
    state: "candidate" | "confirmed" | "denied" | "locating" | "none" | "unavailable"
): Promise<void> {
    await page.locator(
        `[data-testid="hider-pin-status"][data-pin-state="${state}"]`
    ).waitFor();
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

export function makeDistrictFeatureCollection(
    extraProperties: Record<string, unknown> = {}
): { type: "FeatureCollection"; features: unknown[] } {
    const boxes = [
        [-122.44, 37.77, -122.42, 37.79],
        [-122.42, 37.77, -122.40, 37.79],
        [-122.45, 37.795, -122.443, 37.802],
        [-122.44, 37.795, -122.433, 37.802],
        [-122.43, 37.795, -122.423, 37.802],
        [-122.42, 37.795, -122.413, 37.802],
        [-122.41, 37.795, -122.403, 37.802],
        [-122.45, 37.805, -122.443, 37.812],
        [-122.44, 37.805, -122.433, 37.812],
        [-122.43, 37.805, -122.423, 37.812],
        [-122.42, 37.805, -122.413, 37.812],
    ];
    return {
        type: "FeatureCollection",
        features: boxes.map(([west, south, east, north], index) => ({
            type: "Feature",
            properties: {
                sup_dist_num: index + 1,
                sup_dist_name: `District ${index + 1}`,
                ...extraProperties,
            },
            geometry: {
                type: "Polygon",
                coordinates: [[
                    [west, south],
                    [east, south],
                    [east, north],
                    [west, north],
                    [west, south],
                ]],
            },
        })),
    };
}

export const DISTRICT_FEATURES = makeDistrictFeatureCollection();
export const DISTRICT_REVISION = captureDistrictMatchingRevision(
    DISTRICT_FEATURES as unknown as MatchingDistrictsInput
) as string;
