import type { Feature, GeoJsonProperties, Geometry } from "geojson";

import { MapStatus } from "../consts/mapLayers.ts";
import { areaContains, type Area, type CluePoint } from "./clues.ts";
import type { MatchingCandidate } from "./landmarkMatching.ts";

/**
 * District Matching: the question is the district that contains the search
 * point. Unlike a landmark there is no nearest feature and no meaningful
 * distance, so containment is the only selection rule. The seeker may still
 * override the proposal by tapping another district.
 */

export type DistrictFeature = Feature<Geometry, GeoJsonProperties>;

type DistrictNumberSource = { properties?: GeoJsonProperties };

const SOURCE_KEY_PREFIX = "district-";

function districtArea(feature: DistrictFeature): Area | null {
    const geometry = feature.geometry;
    return geometry.type === "Polygon" || geometry.type === "MultiPolygon"
        ? geometry
        : null;
}

export function districtNumber(feature: DistrictNumberSource): number | null {
    const value = feature.properties?.sup_dist_num;
    const number = typeof value === "number"
        ? value
        : typeof value === "string" ? Number(value) : Number.NaN;
    return Number.isInteger(number) && number >= 1 ? number : null;
}

export function districtSourceKey(number: number): string {
    return `${SOURCE_KEY_PREFIX}${number}`;
}

export function districtLabel(number: number): string {
    return `District ${number}`;
}

export function districtNumberFromKey(sourceKey: string): number | null {
    const match = /^district-(\d+)$/.exec(sourceKey);
    return match ? Number(match[1]) : null;
}

export function districtContaining(
    features: readonly DistrictFeature[],
    point: CluePoint | null
): DistrictFeature | null {
    if (point === null) return null;
    return features.find((feature) => {
        const area = districtArea(feature);
        return districtNumber(feature) !== null &&
            area !== null &&
            areaContains(area, point);
    }) ?? null;
}

function candidateForDistrict(
    feature: DistrictFeature,
    anchor: CluePoint | null
): MatchingCandidate | null {
    const number = districtNumber(feature);
    const area = districtArea(feature);
    if (number === null || area === null) return null;
    return {
        layer: MapStatus.SUPERVISOR_DISTRICTS,
        label: districtLabel(number),
        sourceKey: districtSourceKey(number),
        area,
        distanceMiles: null,
        point: anchor,
    };
}

/** The district containing the search point, or null when none does. */
export function districtCandidate(
    features: readonly DistrictFeature[],
    anchor: CluePoint | null
): MatchingCandidate | null {
    const feature = districtContaining(features, anchor);
    return feature ? candidateForDistrict(feature, anchor) : null;
}

/** Restore a district override saved in the draft, even if it is not containing. */
export function districtCandidateForSelection(
    features: readonly DistrictFeature[],
    anchor: CluePoint | null,
    sourceKey: string
): MatchingCandidate | null {
    const number = districtNumberFromKey(sourceKey);
    if (number === null) return null;
    const feature = features.find((candidate) => districtNumber(candidate) === number);
    return feature ? candidateForDistrict(feature, anchor) : null;
}
