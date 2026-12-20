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
    type FinalizedQuestion,
} from "../src/utils/shareLinks.ts";
import { MAP_URL, type GeoPoint } from "./exchangeHarness.ts";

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
