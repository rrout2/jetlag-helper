import { distance } from "@turf/turf";

import { BOTTOM_RIGHT, TOP_LEFT } from "../consts/coordinates.ts";
import {
    polygonArea,
    type Area,
    type CluePoint,
} from "./clues.ts";
import { isGeoPoint } from "./geoPoint.ts";
import type { ConfiguredQuestion, QuestionAnswer } from "./questionOutcome.ts";
import {
    CURRENT_THERMOMETER_GEOMETRY_VERSION,
    LEGACY_THERMOMETER_GEOMETRY_VERSION,
    createThermometerMetadata,
    thermometerGeometryVersion,
    type ThermometerGeometryVersion,
    type ThermometerMetadata,
} from "./thermometerMetadata.ts";

/**
 * Thermometer geometry and draft shape.
 *
 * Hotter keeps the half of the map closer to the finish, so the configured
 * question carries the finish side as its area and the shared preview seam
 * maps Hotter/Colder onto the generic keep/exclude answers:
 *   Hotter = keep the finish side, Colder = exclude it (keep the start side).
 *
 * New questions use the geographic equal-distance boundary (geodesic distance
 * on the sphere). Legacy clues keep the original projected divider unless an
 * endpoint is explicitly corrected.
 */

export const THERMOMETER_PRESETS = [0.5, 1, 2] as const;
export const DEFAULT_THERMOMETER_TARGET = "1";
export const MIN_THERMOMETER_SEPARATION_MILES = 1e-6;

const RADIANS_PER_DEGREE = Math.PI / 180;
const WEST = TOP_LEFT.longitude;
const EAST = BOTTOM_RIGHT.longitude;
const NORTH = TOP_LEFT.latitude;
const SOUTH = BOTTOM_RIGHT.latitude;
const MAP_CENTER_LATITUDE = (NORTH + SOUTH) / 2;
const MAP_CENTER_LONGITUDE = (WEST + EAST) / 2;
const MAP_CENTER_LATITUDE_RADIANS = MAP_CENTER_LATITUDE * RADIANS_PER_DEGREE;
const MAP_BOUNDS_EPSILON = 1e-9;
const BOUNDARY_POINT_EPSILON = 1e-8;
const PERIMETER_POSITION_EPSILON = 1e-10;
const PLANE_COMPONENT_EPSILON = 1e-14;
const GEOGRAPHIC_DIVIDER_SEGMENTS = 128;
const DIVIDER_COORDINATE_SCALE = 1e10;
const SIDE_EQUALITY_EPSILON = 1e-12;

type XY = [number, number];
type Vec3 = [number, number, number];

export type ThermometerDraft = {
    kind: "thermometer";
    start: CluePoint | null;
    finish: CluePoint | null;
    target: string;
};

export type ThermometerPointSide = "start" | "finish";
export type ThermometerSuggestion = "hotter" | "colder";

export function isThermometerDraft(value: unknown): value is ThermometerDraft {
    const draft = value as Partial<ThermometerDraft> | null;
    return draft !== null &&
        typeof draft === "object" &&
        draft.kind === "thermometer" &&
        (draft.start === null || isGeoPoint(draft.start)) &&
        (draft.finish === null || isGeoPoint(draft.finish)) &&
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

export function thermometerDistancesMiles(
    start: CluePoint,
    finish: CluePoint,
    point: CluePoint
): { start: number; finish: number } | null {
    if (!isGeoPoint(start) || !isGeoPoint(finish) || !isGeoPoint(point)) {
        return null;
    }
    return {
        start: thermometerDistanceMiles(start, point),
        finish: thermometerDistanceMiles(finish, point),
    };
}

function endpointsAreSeparated(start: CluePoint, finish: CluePoint): boolean {
    if (!isGeoPoint(start) || !isGeoPoint(finish)) return false;
    const separatedMiles = thermometerDistanceMiles(start, finish);
    return Number.isFinite(separatedMiles) &&
        separatedMiles >= MIN_THERMOMETER_SEPARATION_MILES;
}

function toUnitVector(point: CluePoint): Vec3 {
    const latitude = point.latitude * RADIANS_PER_DEGREE;
    const longitude = point.longitude * RADIANS_PER_DEGREE;
    const cosLatitude = Math.cos(latitude);
    return [
        cosLatitude * Math.cos(longitude),
        cosLatitude * Math.sin(longitude),
        Math.sin(latitude),
    ];
}

function roundDividerCoordinate(value: number): number {
    return Math.round(value * DIVIDER_COORDINATE_SCALE) / DIVIDER_COORDINATE_SCALE;
}

function fromUnitVector(vector: Vec3): CluePoint {
    return {
        longitude: roundDividerCoordinate(
            Math.atan2(vector[1], vector[0]) / RADIANS_PER_DEGREE
        ),
        latitude: roundDividerCoordinate(
            Math.asin(clamp(vector[2], -1, 1)) / RADIANS_PER_DEGREE
        ),
    };
}

function dot(a: Vec3, b: Vec3): number {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function clamp(value: number, minimum: number, maximum: number): number {
    return Math.min(maximum, Math.max(minimum, value));
}

/**
 * The one oriented geographic bisector primitive: its unit normal points
 * toward the start side, so positive projection is the start half. Both the
 * point comparison and the drawn/deducted divider use this orientation.
 */
type GeographicBisector = {
    /** Unit normal oriented toward `start`. */
    normal: Vec3;
};

function geographicBisector(
    start: CluePoint,
    finish: CluePoint
): GeographicBisector | null {
    if (!endpointsAreSeparated(start, finish)) return null;
    const startVector = toUnitVector(start);
    const finishVector = toUnitVector(finish);
    const normal = normalize([
        startVector[0] - finishVector[0],
        startVector[1] - finishVector[1],
        startVector[2] - finishVector[2],
    ]);
    return normal ? { normal } : null;
}

function sideForBisector(
    bisector: GeographicBisector,
    point: CluePoint
): ThermometerPointSide | null {
    if (!isGeoPoint(point)) return null;
    const projection = dot(toUnitVector(point), bisector.normal);
    if (Math.abs(projection) <= SIDE_EQUALITY_EPSILON) return null;
    return projection > 0 ? "start" : "finish";
}

/**
 * The shared exact comparison for a Hider pin, previews and recorded answers.
 * `start` and `finish` are the geographic endpoint distances; equality returns
 * null without rounding or an uncertainty buffer.
 */
export function thermometerPointSide(
    start: CluePoint,
    finish: CluePoint,
    point: CluePoint
): ThermometerPointSide | null {
    const bisector = geographicBisector(start, finish);
    return bisector ? sideForBisector(bisector, point) : null;
}

export function thermometerSuggestion(
    start: CluePoint,
    finish: CluePoint,
    point: CluePoint
): ThermometerSuggestion | null {
    const side = thermometerPointSide(start, finish, point);
    if (side === null) return null;
    return side === "finish" ? "hotter" : "colder";
}

export function thermometerAnswerForPoint(
    start: CluePoint,
    finish: CluePoint,
    point: CluePoint
): QuestionAnswer | null {
    const side = thermometerPointSide(start, finish, point);
    if (side === null) return null;
    return side === "finish" ? "keep" : "exclude";
}

function normalize(vector: Vec3): Vec3 | null {
    const length = Math.hypot(vector[0], vector[1], vector[2]);
    if (!Number.isFinite(length) || length <= Number.EPSILON) return null;
    return [vector[0] / length, vector[1] / length, vector[2] / length];
}

export type ThermometerSides = {
    /** The half of the map closer to the start. */
    start: Area;
    /** The half of the map closer to the finish. */
    finish: Area;
    /** The dividing line (a polyline clipped to the map bounds). */
    divider: CluePoint[];
};

export function thermometerSides(
    start: CluePoint,
    finish: CluePoint,
    geometryVersion: ThermometerGeometryVersion = CURRENT_THERMOMETER_GEOMETRY_VERSION
): ThermometerSides | null {
    return geometryVersion === LEGACY_THERMOMETER_GEOMETRY_VERSION
        ? projectedThermometerSides(start, finish)
        : geographicThermometerSides(start, finish);
}

/** The displayed Thermometer divider, using the same rule as the deductions. */
export function thermometerDivider(
    start: CluePoint,
    finish: CluePoint,
    geometryVersion: ThermometerGeometryVersion = CURRENT_THERMOMETER_GEOMETRY_VERSION
): CluePoint[] | null {
    return thermometerSides(start, finish, geometryVersion)?.divider ?? null;
}

/**
 * Build the question consumed by the shared preview/record seam. The finish
 * side is the kept area, so a Hotter reply is `keep` and Colder is `exclude`.
 */
/**
 * The divider rule for an edit preview: keep a legacy clue's original rule
 * when neither endpoint changed, and switch to geographic as soon as one did.
 */
export function thermometerEditGeometryVersion(
    previous: ThermometerMetadata | undefined,
    start: CluePoint | null,
    finish: CluePoint | null
): ThermometerGeometryVersion {
    if (
        previous &&
        sameThermometerPoint(previous.start, start) &&
        sameThermometerPoint(previous.finish, finish)
    ) {
        return thermometerGeometryVersion(previous);
    }
    return CURRENT_THERMOMETER_GEOMETRY_VERSION;
}

export function thermometerQuestion(
    start: CluePoint,
    finish: CluePoint,
    targetMiles?: number,
    geometryVersion: ThermometerGeometryVersion = CURRENT_THERMOMETER_GEOMETRY_VERSION
): ConfiguredQuestion | null {
    const sides = thermometerSides(start, finish, geometryVersion);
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
            : createThermometerMetadata(start, finish, targetMiles, geometryVersion),
    };
}

/**
 * An awaiting question is not recorded yet, so a legacy pending question is
 * interpreted with the current geographic rule when it is loaded or answered.
 */
export function upgradeThermometerQuestion(
    question: ConfiguredQuestion
): ConfiguredQuestion {
    if (question.kind !== "thermometer" || !question.thermometer) return question;
    if (
        thermometerGeometryVersion(question.thermometer) ===
        CURRENT_THERMOMETER_GEOMETRY_VERSION
    ) {
        return question;
    }
    const upgraded = thermometerQuestion(
        question.thermometer.start,
        question.thermometer.finish,
        question.thermometer.target,
        CURRENT_THERMOMETER_GEOMETRY_VERSION
    );
    if (!upgraded || upgraded.kind !== "thermometer") return question;
    return {
        ...question,
        area: upgraded.area,
        thermometer: upgraded.thermometer,
    };
}

/* -------------------------------------------------------------------------- */
/* Geographic equal-distance boundary                                         */
/* -------------------------------------------------------------------------- */

function geographicThermometerSides(
    start: CluePoint,
    finish: CluePoint
): ThermometerSides | null {
    const bisector = geographicBisector(start, finish);
    if (!bisector) return null;

    const intersections = boundaryIntersections(bisector.normal);
    if (!intersections || intersections.length !== 2) return null;
    const divider = sampleGeographicDivider(intersections[0], intersections[1]);
    if (!divider) return null;
    const rings = splitBoundsByDivider(divider);
    if (!rings) return null;

    const [ringA, ringB] = rings;
    const sideA = ringSide(ringA, bisector);
    const sideB = ringSide(ringB, bisector);
    if (!sideA || !sideB || sideA === sideB) return null;
    const startPoints = sideA === "start" ? ringA : ringB;
    const finishPoints = sideA === "finish" ? ringA : ringB;
    const startArea = polygonArea(startPoints);
    const finishArea = polygonArea(finishPoints);
    if (!startArea || !finishArea) return null;

    return { start: startArea, finish: finishArea, divider };
}

function boundaryIntersections(normal: Vec3): CluePoint[] | null {
    const points: CluePoint[] = [];
    const add = (longitude: number, latitude: number) => {
        if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return;
        let lon = longitude;
        let lat = latitude;
        if (Math.abs(lat - SOUTH) <= MAP_BOUNDS_EPSILON) lat = SOUTH;
        else if (Math.abs(lat - NORTH) <= MAP_BOUNDS_EPSILON) lat = NORTH;
        if (Math.abs(lon - WEST) <= MAP_BOUNDS_EPSILON) lon = WEST;
        else if (Math.abs(lon - EAST) <= MAP_BOUNDS_EPSILON) lon = EAST;
        if (
            lon < WEST - MAP_BOUNDS_EPSILON ||
            lon > EAST + MAP_BOUNDS_EPSILON ||
            lat < SOUTH - MAP_BOUNDS_EPSILON ||
            lat > NORTH + MAP_BOUNDS_EPSILON
        ) {
            return;
        }
        lon = roundDividerCoordinate(clamp(lon, WEST, EAST));
        lat = roundDividerCoordinate(clamp(lat, SOUTH, NORTH));
        if (
            points.some((point) =>
                Math.abs(point.longitude - lon) <= BOUNDARY_POINT_EPSILON &&
                Math.abs(point.latitude - lat) <= BOUNDARY_POINT_EPSILON
            )
        ) {
            return;
        }
        points.push({ longitude: lon, latitude: lat });
    };

    if (Math.abs(normal[2]) > PLANE_COMPONENT_EPSILON) {
        for (const longitude of [WEST, EAST]) {
            const lambda = longitude * RADIANS_PER_DEGREE;
            const term = normal[0] * Math.cos(lambda) +
                normal[1] * Math.sin(lambda);
            const rawLatitude = Math.atan2(-term, normal[2]);
            const latitude = rawLatitude +
                Math.PI *
                    Math.round((MAP_CENTER_LATITUDE_RADIANS - rawLatitude) /
                        Math.PI);
            const degrees = latitude / RADIANS_PER_DEGREE;
            if (
                degrees >= SOUTH - MAP_BOUNDS_EPSILON &&
                degrees <= NORTH + MAP_BOUNDS_EPSILON
            ) {
                add(longitude, degrees);
            }
        }
    }

    const horizontal = Math.hypot(normal[0], normal[1]);
    if (horizontal > PLANE_COMPONENT_EPSILON) {
        const phase = Math.atan2(normal[1], normal[0]);
        for (const latitude of [SOUTH, NORTH]) {
            const phi = latitude * RADIANS_PER_DEGREE;
            const ratio = -normal[2] * Math.tan(phi) / horizontal;
            if (!Number.isFinite(ratio) || Math.abs(ratio) > 1 + 1e-12) continue;
            const alpha = Math.acos(clamp(ratio, -1, 1));
            for (const sign of [-1, 1]) {
                const rawLongitude = (phase + sign * alpha) / RADIANS_PER_DEGREE;
                const longitude = rawLongitude +
                    360 * Math.round((MAP_CENTER_LONGITUDE - rawLongitude) / 360);
                if (
                    longitude >= WEST - MAP_BOUNDS_EPSILON &&
                    longitude <= EAST + MAP_BOUNDS_EPSILON
                ) {
                    add(longitude, latitude);
                }
            }
        }
    }

    return points.length === 2 ? points : null;
}

function sampleGeographicDivider(
    first: CluePoint,
    second: CluePoint
): CluePoint[] | null {
    const firstVector = toUnitVector(first);
    const secondVector = toUnitVector(second);
    const omega = Math.acos(clamp(dot(firstVector, secondVector), -1, 1));
    if (!Number.isFinite(omega) || omega <= Number.EPSILON) return null;
    const sinOmega = Math.sin(omega);
    if (Math.abs(sinOmega) <= Number.EPSILON) return null;

    const points: CluePoint[] = [first];
    for (let index = 1; index < GEOGRAPHIC_DIVIDER_SEGMENTS; index++) {
        const fraction = index / GEOGRAPHIC_DIVIDER_SEGMENTS;
        const firstWeight = Math.sin((1 - fraction) * omega) / sinOmega;
        const secondWeight = Math.sin(fraction * omega) / sinOmega;
        const vector: Vec3 = [
            firstVector[0] * firstWeight + secondVector[0] * secondWeight,
            firstVector[1] * firstWeight + secondVector[1] * secondWeight,
            firstVector[2] * firstWeight + secondVector[2] * secondWeight,
        ];
        points.push(fromUnitVector(vector));
    }
    points.push(second);
    return points;
}

const BOUNDS_CORNERS: readonly CluePoint[] = [
    { longitude: WEST, latitude: SOUTH },
    { longitude: EAST, latitude: SOUTH },
    { longitude: EAST, latitude: NORTH },
    { longitude: WEST, latitude: NORTH },
];

function splitBoundsByDivider(
    divider: CluePoint[]
): [CluePoint[], CluePoint[]] | null {
    if (divider.length < 2) return null;
    let ordered = divider;
    let startPosition = perimeterPosition(ordered[0]);
    let endPosition = perimeterPosition(ordered[ordered.length - 1]);
    if (!Number.isFinite(startPosition) || !Number.isFinite(endPosition)) return null;
    if (startPosition > endPosition) {
        ordered = [...divider].reverse();
        [startPosition, endPosition] = [endPosition, startPosition];
    }
    if (Math.abs(endPosition - startPosition) <= PERIMETER_POSITION_EPSILON) {
        return null;
    }

    const first = ordered[0];
    const last = ordered[ordered.length - 1];
    const interior = ordered.slice(1, -1);
    const forwardArc = cornerPointsBetween(startPosition, endPosition);
    const backwardArc = cornerPointsBetween(endPosition, startPosition);
    const ringA = [
        first,
        ...forwardArc,
        last,
        ...interior.slice().reverse(),
    ];
    const ringB = [
        last,
        ...backwardArc,
        first,
        ...interior,
    ];
    return [ringA, ringB];
}

function perimeterWidth(): number {
    return EAST - WEST;
}

function perimeterHeight(): number {
    return NORTH - SOUTH;
}

function perimeterPosition(point: CluePoint): number {
    const width = perimeterWidth();
    const height = perimeterHeight();
    const { longitude, latitude } = point;
    if (Math.abs(latitude - SOUTH) <= MAP_BOUNDS_EPSILON) {
        return clamp(longitude, WEST, EAST) - WEST;
    }
    if (Math.abs(longitude - EAST) <= MAP_BOUNDS_EPSILON) {
        return width + clamp(latitude, SOUTH, NORTH) - SOUTH;
    }
    if (Math.abs(latitude - NORTH) <= MAP_BOUNDS_EPSILON) {
        return width + height + EAST - clamp(longitude, WEST, EAST);
    }
    if (Math.abs(longitude - WEST) <= MAP_BOUNDS_EPSILON) {
        return 2 * width + height + NORTH - clamp(latitude, SOUTH, NORTH);
    }
    return Number.NaN;
}

function cornerPointsBetween(from: number, to: number): CluePoint[] {
    const width = perimeterWidth();
    const height = perimeterHeight();
    const total = 2 * (width + height);
    const end = to > from ? to : to + total;
    const cornerPositions = [0, width, width + height, 2 * width + height];
    const found: { position: number; point: CluePoint }[] = [];
    BOUNDS_CORNERS.forEach((point, index) => {
        const base = cornerPositions[index];
        for (const offset of [0, total]) {
            const position = base + offset;
            if (
                position > from + PERIMETER_POSITION_EPSILON &&
                position < end - PERIMETER_POSITION_EPSILON
            ) {
                found.push({ position, point });
            }
        }
    });
    return found
        .sort((a, b) => a.position - b.position)
        .map(({ point }) => point);
}

function ringSide(
    ring: readonly CluePoint[],
    bisector: GeographicBisector
): ThermometerPointSide | null {
    for (const corner of BOUNDS_CORNERS) {
        if (!ring.some((point) =>
            Math.abs(point.longitude - corner.longitude) <= BOUNDARY_POINT_EPSILON &&
            Math.abs(point.latitude - corner.latitude) <= BOUNDARY_POINT_EPSILON
        )) {
            continue;
        }
        const side = sideForBisector(bisector, corner);
        if (side) return side;
    }
    return null;
}

/* -------------------------------------------------------------------------- */
/* Legacy projected boundary (kept for existing recorded clues)               */
/* -------------------------------------------------------------------------- */

/**
 * Split the city map along the old Web Mercator perpendicular bisector.
 * Legacy clues keep this geometry until an endpoint is explicitly corrected.
 */
function projectedThermometerSides(
    start: CluePoint,
    finish: CluePoint
): ThermometerSides | null {
    if (!endpointsAreSeparated(start, finish)) return null;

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
