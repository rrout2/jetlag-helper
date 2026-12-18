import type { MapCoordinates } from "../consts/coordinates.ts";
import { MapStatus, type MapStatusType } from "../consts/mapLayers.ts";
import type { Area } from "./clues.ts";
import {
    districtLabel,
    districtNumber,
    districtSourceKey,
    type DistrictFeature,
} from "./districtMatching.ts";
import { isArea } from "./geoJson.ts";
import { isGeoPoint, type GeoPoint } from "./geoPoint.ts";
import { landmarkSourceKey } from "./landmarkMatching.ts";

/**
 * Normalized Matching map data shared by revision capture and assistance.
 * Inputs are validated once here so both paths agree on which features exist
 * and what makes the data unusable.
 */

export type MatchingDistrictsInput =
    | readonly DistrictFeature[]
    | { readonly features: readonly DistrictFeature[] }
    | null
    | undefined;

export type MatchingMapData = {
    /** Landmarks for the question's category, when it is a landmark category. */
    landmarks?: readonly MapCoordinates[] | null;
    /** Supervisor district features, when the question is a district category. */
    districts?: MatchingDistrictsInput;
};

export type MatchingSelection = {
    category: MapStatusType;
    sourceKey: string;
    label?: string;
};

export type NormalizedLandmark = {
    kind: "landmark";
    category: MapStatusType;
    sourceKey: string;
    label: string;
    point: GeoPoint;
    rawName: string | null;
};

export type NormalizedDistrict = {
    kind: "district";
    category: typeof MapStatus.SUPERVISOR_DISTRICTS;
    sourceKey: string;
    label: string;
    districtNumber: number;
    geometry: Area;
};

export type NormalizedFeature = NormalizedLandmark | NormalizedDistrict;

export type CategoryData =
    | { kind: "landmarks"; category: MapStatusType; entries: NormalizedLandmark[] }
    | {
          kind: "districts";
          category: typeof MapStatus.SUPERVISOR_DISTRICTS;
          entries: NormalizedDistrict[];
      }
    | { kind: "unsupported-category" }
    | { kind: "missing-map-data" };

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function isLandmarkMatchingCategory(category: MapStatusType): boolean {
    return Number.isInteger(category) &&
        category >= MapStatus.AQUARIUM &&
        category <= MapStatus.FOREIGN_CONSULATES &&
        category !== MapStatus.SUPERVISOR_DISTRICTS;
}

function districtFeatures(
    input: MatchingDistrictsInput
): readonly DistrictFeature[] | null {
    if (Array.isArray(input)) return input as readonly DistrictFeature[];
    if (isRecord(input) && Array.isArray(input.features)) {
        return input.features as readonly DistrictFeature[];
    }
    return null;
}

function normalizeLandmarks(
    category: MapStatusType,
    landmarks: readonly MapCoordinates[] | null | undefined
): NormalizedLandmark[] | null {
    if (!isLandmarkMatchingCategory(category)) return null;
    if (!Array.isArray(landmarks) || landmarks.length === 0) return null;

    const entries: NormalizedLandmark[] = [];
    const seenKeys = new Set<string>();
    for (const landmark of landmarks) {
        if (!isRecord(landmark)) return null;
        const { name } = landmark as { name?: unknown };
        if (name !== undefined && typeof name !== "string") return null;
        if (!isGeoPoint(landmark)) return null;

        const point: GeoPoint = {
            longitude: landmark.longitude,
            latitude: landmark.latitude,
        };
        const sourceKey = landmarkSourceKey(category, point);
        if (seenKeys.has(sourceKey)) return null;
        seenKeys.add(sourceKey);

        const rawName = typeof name === "string" ? name : null;
        entries.push({
            kind: "landmark",
            category,
            sourceKey,
            label: rawName?.trim() || "Landmark",
            point,
            rawName,
        });
    }
    return entries;
}

function normalizeDistricts(input: MatchingDistrictsInput): NormalizedDistrict[] | null {
    const features = districtFeatures(input);
    if (!features || features.length === 0) return null;

    const entries: NormalizedDistrict[] = [];
    const seenNumbers = new Set<number>();
    for (const feature of features) {
        if (!isRecord(feature)) return null;
        const number = districtNumber(feature as DistrictFeature);
        if (number === null || seenNumbers.has(number)) return null;
        const geometry = feature.geometry;
        if (!isArea(geometry)) return null;
        seenNumbers.add(number);
        entries.push({
            kind: "district",
            category: MapStatus.SUPERVISOR_DISTRICTS,
            sourceKey: districtSourceKey(number),
            label: districtLabel(number),
            districtNumber: number,
            geometry,
        });
    }
    return entries.sort((a, b) => a.districtNumber - b.districtNumber);
}

export function loadCategoryData(
    category: MapStatusType,
    mapData: MatchingMapData | null | undefined
): CategoryData {
    if (category === MapStatus.SUPERVISOR_DISTRICTS) {
        const entries = normalizeDistricts(mapData?.districts);
        return entries
            ? { kind: "districts", category, entries }
            : { kind: "missing-map-data" };
    }
    if (!isLandmarkMatchingCategory(category)) {
        return { kind: "unsupported-category" };
    }
    const entries = normalizeLandmarks(category, mapData?.landmarks);
    return entries
        ? { kind: "landmarks", category, entries }
        : { kind: "missing-map-data" };
}
