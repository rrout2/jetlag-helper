import type { MapCoordinates } from "../consts/coordinates.ts";
import type { MapStatusType } from "../consts/mapLayers.ts";
import { polygonArea, type Area, type CluePoint } from "./clues.ts";

/**
 * Landmark Matching: choose the landmark nearest a search point, keep the
 * Voronoi region around that landmark as the question, and let the seeker
 * override the proposal by tapping another marker.
 */

const EARTH_RADIUS_MILES = 3958.8;
const RADIANS_PER_DEGREE = Math.PI / 180;

export type LandmarkSelection = {
    sourceKey: string;
    label: string;
    /** The proposed point, or null for a region such as a district. */
    point: CluePoint | null;
};

export type MatchingCandidate = LandmarkSelection & {
    layer: MapStatusType;
    area: Area;
    /** Distance from the search point, or null while no point is set. */
    distanceMiles: number | null;
};

export function landmarkSourceKey(
    layer: MapStatusType,
    point: CluePoint
): string {
    return `landmark:${layer}:${point.longitude}:${point.latitude}`;
}

/**
 * Great-circle distance in miles, so the panel never shows degrees.
 *
 * Uses the same spherical haversine rule as the shared
 * `thermometerDistanceMiles` helper (Radar and Thermometer); their formulas
 * are equivalent, and the material difference is the standard mean Earth-radius
 * constant (~0.001%), which is immaterial for nearest-landmark selection and
 * display rounding.
 */
export function pointDistanceMiles(a: CluePoint, b: CluePoint): number {
    const deltaLatitude = (b.latitude - a.latitude) * RADIANS_PER_DEGREE;
    const deltaLongitude = (b.longitude - a.longitude) * RADIANS_PER_DEGREE;
    const latitudeA = a.latitude * RADIANS_PER_DEGREE;
    const latitudeB = b.latitude * RADIANS_PER_DEGREE;
    const haversine =
        Math.sin(deltaLatitude / 2) ** 2 +
        Math.cos(latitudeA) * Math.cos(latitudeB) *
            Math.sin(deltaLongitude / 2) ** 2;
    return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

export function nearestLandmarkIndex(
    points: readonly MapCoordinates[],
    anchor: CluePoint
): number | null {
    let nearest: number | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    points.forEach((point, index) => {
        const distance = pointDistanceMiles(anchor, point);
        if (distance < nearestDistance) {
            nearest = index;
            nearestDistance = distance;
        }
    });
    return nearest;
}

/**
 * Build a candidate from one landmark. The seeker's precise position is used
 * for distance only; the deduction is the whole region around the landmark.
 */
export function candidateForIndex(
    layer: MapStatusType,
    points: readonly MapCoordinates[],
    cells: ReadonlyArray<readonly CluePoint[] | null>,
    index: number,
    anchor: CluePoint | null
): MatchingCandidate | null {
    const point = points[index];
    const cell = cells[index];
    if (!point || !cell) return null;
    const area = polygonArea(cell);
    if (!area) return null;
    return {
        layer,
        label: point.name?.trim() || "Landmark",
        point: { longitude: point.longitude, latitude: point.latitude },
        sourceKey: landmarkSourceKey(layer, point),
        area,
        distanceMiles: anchor ? pointDistanceMiles(anchor, point) : null,
    };
}

/**
 * The nearest landmark for a search point. Without a point there is nothing
 * to measure, so no landmark is proposed until one is placed or tapped.
 */
export function nearestCandidate(
    layer: MapStatusType,
    points: readonly MapCoordinates[],
    cells: ReadonlyArray<readonly CluePoint[] | null>,
    anchor: CluePoint | null
): MatchingCandidate | null {
    if (anchor === null) return null;
    const index = nearestLandmarkIndex(points, anchor);
    return index === null
        ? null
        : candidateForIndex(layer, points, cells, index, anchor);
}

/** Restore a marker override saved in the draft, even if another is nearer. */
export function candidateForSelection(
    layer: MapStatusType,
    points: readonly MapCoordinates[],
    cells: ReadonlyArray<readonly CluePoint[] | null>,
    anchor: CluePoint | null,
    sourceKey: string
): MatchingCandidate | null {
    const index = points.findIndex(
        (point) => landmarkSourceKey(layer, point) === sourceKey
    );
    return index === -1
        ? null
        : candidateForIndex(layer, points, cells, index, anchor);
}

export function formatMiles(miles: number | null): string | null {
    if (miles === null || !Number.isFinite(miles)) return null;
    if (miles < 0.1) return "<0.1 mi away";
    return `${miles.toFixed(1)} mi away`;
}
