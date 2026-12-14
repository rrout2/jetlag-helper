import { distance } from "@turf/turf";

import { BOTTOM_RIGHT, TOP_LEFT } from "../consts/coordinates.ts";
import {
    polygonArea,
    type Area,
    type CluePoint,
} from "./clues.ts";
import type { ConfiguredQuestion } from "./questionOutcome.ts";
import { createThermometerMetadata } from "./thermometerMetadata.ts";

/**
 * Thermometer geometry and draft shape.
 *
 * Hotter keeps the half of the map closer to the finish, so the configured
 * question carries the finish side as its area and the shared preview seam
 * maps Hotter/Colder onto the generic keep/exclude answers:
 *   Hotter = keep the finish side, Colder = exclude it (keep the start side).
 */

export const THERMOMETER_PRESETS = [0.5, 1, 2] as const;
export const DEFAULT_THERMOMETER_TARGET = "1";
export const MIN_THERMOMETER_SEPARATION_MILES = 1e-6;

const RADIANS_PER_DEGREE = Math.PI / 180;

type XY = [number, number];

export type ThermometerDraft = {
    kind: "thermometer";
    start: CluePoint | null;
    finish: CluePoint | null;
    target: string;
};

export function isThermometerDraft(value: unknown): value is ThermometerDraft {
    const draft = value as Partial<ThermometerDraft> | null;
    return draft !== null &&
        typeof draft === "object" &&
        draft.kind === "thermometer" &&
        (draft.start === null || isCluePoint(draft.start)) &&
        (draft.finish === null || isCluePoint(draft.finish)) &&
        typeof draft.target === "string";
}

export function sameThermometerDraft(
    a: ThermometerDraft,
    b: ThermometerDraft
): boolean {
    return samePoint(a.start, b.start) &&
        samePoint(a.finish, b.finish) &&
        a.target === b.target;
}

export function sameThermometerPoint(
    a: CluePoint | null,
    b: CluePoint | null
): boolean {
    return samePoint(a, b);
}

function isCluePoint(value: unknown): value is CluePoint {
    const point = value as CluePoint | null;
    return point !== null &&
        typeof point === "object" &&
        Number.isFinite(point.longitude) &&
        Number.isFinite(point.latitude);
}

function samePoint(a: CluePoint | null, b: CluePoint | null): boolean {
    if (a === null || b === null) return a === b;
    return a.longitude === b.longitude && a.latitude === b.latitude;
}

/** A positive number of miles, or null while the custom field is invalid. */
export function parseThermometerTarget(value: string): number | null {
    if (value.trim() === "") return null;
    const miles = Number(value);
    return Number.isFinite(miles) && miles > 0 ? miles : null;
}

export function thermometerDistanceMiles(
    start: CluePoint,
    finish: CluePoint
): number {
    return distance(
        [start.longitude, start.latitude],
        [finish.longitude, finish.latitude],
        { units: "miles" }
    );
}

export type ThermometerSides = {
    /** The half of the map closer to the start. */
    start: Area;
    /** The half of the map closer to the finish. */
    finish: Area;
    /** The dividing line clipped to the map bounds. */
    divider: [CluePoint, CluePoint];
};

/**
 * Split the city map along the perpendicular bisector of the two endpoints.
 * Returns null for coincident endpoints or when either side has no area, so
 * callers can reject the question instead of dividing by zero.
 */
export function thermometerSides(
    start: CluePoint,
    finish: CluePoint
): ThermometerSides | null {
    if (!isCluePoint(start) || !isCluePoint(finish)) return null;
    const separatedMiles = thermometerDistanceMiles(start, finish);
    if (
        !Number.isFinite(separatedMiles) ||
        separatedMiles < MIN_THERMOMETER_SEPARATION_MILES
    ) {
        return null;
    }

    const a = project(start);
    const b = project(finish);
    const width = b[0] - a[0];
    const height = b[1] - a[1];
    const midpoint: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    // Negative on the start side, positive on the finish side. The expression
    // is the difference of squared distances (scaled by two) and is linear;
    // measuring from the midpoint keeps the large mercator coordinates from
    // cancelling each other.
    const side = ([x, y]: XY) =>
        2 * width * (x - midpoint[0]) + 2 * height * (y - midpoint[1]);

    const rect: XY[] = [
        [TOP_LEFT.longitude, mercatorY(TOP_LEFT.latitude)],
        [BOTTOM_RIGHT.longitude, mercatorY(TOP_LEFT.latitude)],
        [BOTTOM_RIGHT.longitude, mercatorY(BOTTOM_RIGHT.latitude)],
        [TOP_LEFT.longitude, mercatorY(BOTTOM_RIGHT.latitude)],
    ];

    const startPoints = toPoints(clipHalfPlane(rect, side, 1));
    const finishPoints = toPoints(clipHalfPlane(rect, side, -1));
    const dividerPoints = dividerLine(rect, midpoint, [-height, width]);
    if (!startPoints || !finishPoints || !dividerPoints) return null;

    const startArea = polygonArea(startPoints);
    const finishArea = polygonArea(finishPoints);
    if (!startArea || !finishArea) return null;

    return { start: startArea, finish: finishArea, divider: dividerPoints };
}

/**
 * Build the question consumed by the shared preview/record seam. The finish
 * side is the kept area, so a Hotter reply is `keep` and Colder is `exclude`.
 */
export function thermometerQuestion(
    start: CluePoint,
    finish: CluePoint,
    targetMiles?: number
): ConfiguredQuestion | null {
    const sides = thermometerSides(start, finish);
    if (!sides) return null;
    return {
        kind: "thermometer",
        area: sides.finish,
        label: targetMiles === undefined
            ? "Thermometer"
            : `Thermometer · ${targetMiles} mi`,
        location: { point: { ...finish }, label: "Finish" },
        thermometer: targetMiles === undefined
            ? undefined
            : createThermometerMetadata(start, finish, targetMiles),
    };
}

function project(point: CluePoint): XY {
    return [point.longitude, mercatorY(point.latitude)];
}

function mercatorY(latitude: number): number {
    return -Math.log(
        Math.tan(Math.PI / 4 + latitude * RADIANS_PER_DEGREE / 2)
    ) / RADIANS_PER_DEGREE;
}

function inverseMercatorY(y: number): number {
    return (2 * Math.atan(Math.exp(-y * RADIANS_PER_DEGREE)) - Math.PI / 2) /
        RADIANS_PER_DEGREE;
}

function toPoints(ring: XY[]): CluePoint[] | null {
    if (ring.length < 3) return null;
    return ring.map(([longitude, y]) => ({
        longitude,
        latitude: inverseMercatorY(y),
    }));
}

/**
 * Sutherland–Hodgman clip against one half-plane. `sign` is +1 for the start
 * side (side <= 0) and -1 for the finish side (side >= 0).
 */
function clipHalfPlane(
    polygon: readonly XY[],
    side: (point: XY) => number,
    sign: 1 | -1
): XY[] {
    const inside = (point: XY) => sign * side(point) <= 0;
    const output: XY[] = [];
    for (let index = 0; index < polygon.length; index++) {
        const current = polygon[index];
        const previous = polygon[(index + polygon.length - 1) % polygon.length];
        const currentIn = inside(current);
        const previousIn = inside(previous);
        if (currentIn !== previousIn) {
            output.push(intersection(previous, current, side));
        }
        if (currentIn) output.push(current);
    }
    return output;
}

function intersection(from: XY, to: XY, side: (point: XY) => number): XY {
    const fromSide = side(from);
    const toSide = side(to);
    const t = fromSide / (fromSide - toSide);
    return [
        from[0] + t * (to[0] - from[0]),
        from[1] + t * (to[1] - from[1]),
    ];
}

/** Clip an infinite line through `origin` to the rectangle. */
function dividerLine(
    rect: readonly XY[],
    origin: XY,
    direction: XY
): [CluePoint, CluePoint] | null {
    const [west, south] = rect[0];
    const [east, north] = rect[2];
    let first = -Infinity;
    let last = Infinity;

    for (const [value, delta, min, max] of [
        [origin[0], direction[0], west, east],
        [origin[1], direction[1], south, north],
    ] as const) {
        if (Math.abs(delta) < Number.EPSILON) {
            if (value < min || value > max) return null;
            continue;
        }
        const a = (min - value) / delta;
        const b = (max - value) / delta;
        first = Math.max(first, Math.min(a, b));
        last = Math.min(last, Math.max(a, b));
    }

    if (!Number.isFinite(first) || !Number.isFinite(last) || first >= last) {
        return null;
    }

    return [
        unproject([
            origin[0] + first * direction[0],
            origin[1] + first * direction[1],
        ]),
        unproject([
            origin[0] + last * direction[0],
            origin[1] + last * direction[1],
        ]),
    ];
}

function unproject([longitude, y]: XY): CluePoint {
    return { longitude, latitude: inverseMercatorY(y) };
}
