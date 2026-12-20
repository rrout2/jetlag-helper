import type { MapCoordinates } from "../consts/coordinates.ts";
import { MapStatus, type MapStatusType } from "../consts/mapLayers.ts";
import {
    loadCategoryData,
    type CategoryData,
    type MatchingDistrictsInput,
    type MatchingMapData,
    type MatchingSelection,
} from "./matchingData.ts";

/**
 * Deterministic Matching map data revisions. Revisions are derived from the
 * data actually used to finalize a selection, so unrelated categories and
 * boundary metadata never change compatibility.
 */

export type MatchingDataRevision = string;

export function isMatchingDataRevision(value: unknown): value is MatchingDataRevision {
    return typeof value === "string" && value.trim().length > 0;
}

function compareCanonical(a: unknown, b: unknown): number {
    const left = JSON.stringify(a);
    const right = JSON.stringify(b);
    return left < right ? -1 : left > right ? 1 : 0;
}

function hex(value: number): string {
    return (value >>> 0).toString(16).padStart(8, "0");
}

function hashRevision(canonical: string): MatchingDataRevision {
    let first = 0x811c9dc5;
    let second = 0x9e3779b9;
    for (let index = 0; index < canonical.length; index += 1) {
        const code = canonical.charCodeAt(index);
        first = Math.imul(first ^ code, 0x01000193) >>> 0;
        second = Math.imul(second ^ code, 0x85ebca6b) >>> 0;
        second = (second ^ (second >>> 13)) >>> 0;
    }
    second = Math.imul(second ^ canonical.length, 0x27d4eb2d) >>> 0;
    return `m1-${hex(first)}${hex(second)}`;
}

export function revisionFromData(data: CategoryData): MatchingDataRevision | null {
    if (data.kind === "landmarks") {
        const records = data.entries
            .map(({ point, rawName }) => [point.longitude, point.latitude, rawName])
            .sort(compareCanonical);
        return hashRevision(
            `landmark-v1\0${data.category}\0${JSON.stringify(records)}`
        );
    }
    if (data.kind === "districts") {
        const records = data.entries.map(
            ({ districtNumber: number, geometry }) => [number, geometry]
        );
        return hashRevision(`district-v1\0${JSON.stringify(records)}`);
    }
    return null;
}

/** Revision of one landmark category, or null when its data is unusable. */
export function captureLandmarkMatchingRevision(
    category: MapStatusType,
    landmarks: readonly MapCoordinates[] | null | undefined
): MatchingDataRevision | null {
    const data = loadCategoryData(category, { landmarks });
    return data.kind === "landmarks" ? revisionFromData(data) : null;
}

/** Revision of the supervisor district boundaries, or null when unusable. */
export function captureDistrictMatchingRevision(
    districts: MatchingDistrictsInput
): MatchingDataRevision | null {
    const data = loadCategoryData(MapStatus.SUPERVISOR_DISTRICTS, { districts });
    return data.kind === "districts" ? revisionFromData(data) : null;
}

/**
 * Capture the map data revision for a Matching selection's category. The
 * Seeker can call this with the exact dataset used to finalize the selection
 * (including a manual override) and carry the result on the question.
 */
export function captureMatchingRevision(
    category: MapStatusType,
    mapData: MatchingMapData | null | undefined
): MatchingDataRevision | null {
    return revisionFromData(loadCategoryData(category, mapData));
}

/**
 * Capture a revision only when the finalized selection resolves in the given
 * map data, including a manual override. Use this before claiming a known
 * revision on a new question link.
 */
export function captureMatchingSelectionRevision(
    selection: MatchingSelection,
    mapData: MatchingMapData | null | undefined
): MatchingDataRevision | null {
    const data = loadCategoryData(selection.category, mapData);
    if (data.kind !== "landmarks" && data.kind !== "districts") return null;
    const resolves = data.entries.some(
        (entry) => entry.sourceKey === selection.sourceKey
    );
    return resolves ? revisionFromData(data) : null;
}
