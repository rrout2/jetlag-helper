import { area, bboxPolygon } from "@turf/turf";

import { BOTTOM_RIGHT, TOP_LEFT } from "../src/consts/coordinates.ts";
import type { Area } from "../src/utils/clues.ts";

const SQUARE_METERS_PER_SQUARE_MILE = 2_589_988.110336;

/**
 * A rectangular stand-in for the playable city, with the same bounds as the
 * old viewport rectangle. Tests that need precise arithmetic use this shape
 * instead of the detailed San Francisco playable polygon.
 */
export const TEST_PLAYABLE_AREA: Area = bboxPolygon([
    TOP_LEFT.longitude,
    BOTTOM_RIGHT.latitude,
    BOTTOM_RIGHT.longitude,
    TOP_LEFT.latitude,
]).geometry;

export function squareMiles(geometry: Area): number {
    return area(geometry) / SQUARE_METERS_PER_SQUARE_MILE;
}
