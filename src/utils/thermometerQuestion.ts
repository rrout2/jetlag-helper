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
    /** Render each clipped arc independently to avoid drawing across gaps. */
    dividerArcs: CluePoint[][];
    /** All divider samples, for callers inspecting individual points. */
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

/** Divider samples. Use dividerArcs on the sides for rendering. */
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
    if (!intersections) return null;
    // A great circle can cut the map as two disjoint arcs (for example when
    // its apex peeks past the north edge). Partition the planar graph of the
    // bounds and those arcs so each connected component keeps its real side.
    const arcs = clippedGreatCircleArcs(intersections, bisector.normal);
    if (!arcs) return null;

    const partition = partitionBoundsByArcs(arcs, bisector);
    if (!partition) return null;

    const startArea = facesToArea(partition.start);
    const finishArea = facesToArea(partition.finish);
    if (!startArea || !finishArea) return null;

    return {
        start: startArea,
        finish: finishArea,
        dividerArcs: arcs,
        divider: arcs.length === 1 ? arcs[0] : arcs.flat(),
    };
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

    return points.length >= 2 && points.length % 2 === 0 ? points : null;
}

const BOUNDS_CORNERS: readonly CluePoint[] = [
    { longitude: WEST, latitude: SOUTH },
    { longitude: EAST, latitude: SOUTH },
    { longitude: EAST, latitude: NORTH },
    { longitude: WEST, latitude: NORTH },
];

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

const FULL_CIRCLE_RADIANS = Math.PI * 2;

function cross(a: Vec3, b: Vec3): Vec3 {
    return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ];
}

function greatCircleBasis(normal: Vec3): [Vec3, Vec3] | null {
    const reference: Vec3 = Math.abs(normal[2]) < 0.9
        ? [0, 0, 1]
        : [1, 0, 0];
    const first = normalize(cross(normal, reference));
    if (!first) return null;
    const second = cross(normal, first);
    return [first, second];
}

function greatCircleAngle(point: CluePoint, first: Vec3, second: Vec3): number {
    const vector = toUnitVector(point);
    const angle = Math.atan2(dot(vector, second), dot(vector, first));
    return angle < 0 ? angle + FULL_CIRCLE_RADIANS : angle;
}

function greatCirclePointAt(
    first: Vec3,
    second: Vec3,
    angle: number
): CluePoint {
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    return fromUnitVector([
        first[0] * cosine + second[0] * sine,
        first[1] * cosine + second[1] * sine,
        first[2] * cosine + second[2] * sine,
    ]);
}

function insideBounds(point: CluePoint): boolean {
    return point.longitude >= WEST - MAP_BOUNDS_EPSILON &&
        point.longitude <= EAST + MAP_BOUNDS_EPSILON &&
        point.latitude >= SOUTH - MAP_BOUNDS_EPSILON &&
        point.latitude <= NORTH + MAP_BOUNDS_EPSILON;
}

function clippedGreatCircleArcs(
    intersections: readonly CluePoint[],
    normal: Vec3
): CluePoint[][] | null {
    const basis = greatCircleBasis(normal);
    if (!basis) return null;
    const [first, second] = basis;
    const ordered = intersections
        .map((point) => ({
            point,
            angle: greatCircleAngle(point, first, second),
        }))
        .sort((a, b) => a.angle - b.angle);
    if (ordered.length < 2) return null;

    const arcs: CluePoint[][] = [];
    for (let index = 0; index < ordered.length; index++) {
        const from = ordered[index];
        const to = ordered[(index + 1) % ordered.length];
        const delta = (to.angle - from.angle + FULL_CIRCLE_RADIANS) %
            FULL_CIRCLE_RADIANS;
        if (delta <= Number.EPSILON) continue;
        const middle = greatCirclePointAt(
            first,
            second,
            from.angle + delta / 2
        );
        if (!insideBounds(middle)) continue;

        const points: CluePoint[] = [from.point];
        let previousKey = pointKey(from.point);
        for (let step = 1; step < GEOGRAPHIC_DIVIDER_SEGMENTS; step++) {
            const angle = from.angle + delta * (step / GEOGRAPHIC_DIVIDER_SEGMENTS);
            const point = greatCirclePointAt(first, second, angle);
            const key = pointKey(point);
            if (key === previousKey) continue;
            points.push(point);
            previousKey = key;
        }
        const endKey = pointKey(to.point);
        if (previousKey !== endKey) points.push(to.point);
        if (points.length >= 2) arcs.push(points);
    }
    return arcs.length > 0 ? arcs : null;
}

type PartitionFace = {
    side: ThermometerPointSide;
    ring: CluePoint[];
};

function partitionBoundsByArcs(
    arcs: readonly CluePoint[][],
    bisector: GeographicBisector
): { start: CluePoint[][]; finish: CluePoint[][] } | null {
    const vertices = new Map<string, CluePoint>();
    const register = (point: CluePoint): string => {
        const key = pointKey(point);
        if (!vertices.has(key)) vertices.set(key, point);
        return key;
    };

    const adjacency = new Map<string, Set<string>>();
    const allEdges = new Set<string>();
    const boundaryEdges = new Set<string>();
    const connect = (
        firstPoint: CluePoint,
        secondPoint: CluePoint,
        boundary: boolean
    ): void => {
        const first = register(firstPoint);
        const second = register(secondPoint);
        if (first === second) return;
        const edgeKey = first < second ? `${first}|${second}` : `${second}|${first}`;
        if (!allEdges.has(edgeKey)) {
            allEdges.add(edgeKey);
            if (!adjacency.has(first)) adjacency.set(first, new Set());
            if (!adjacency.has(second)) adjacency.set(second, new Set());
            adjacency.get(first)!.add(second);
            adjacency.get(second)!.add(first);
        }
        if (boundary) boundaryEdges.add(edgeKey);
    };

    for (const corner of BOUNDS_CORNERS) register(corner);
    const boundaryPoints = new Map<string, { point: CluePoint; position: number }>();
    const considerBoundary = (point: CluePoint): void => {
        const key = register(point);
        const position = perimeterPosition(point);
        if (!Number.isFinite(position)) return;
        boundaryPoints.set(key, { point, position });
    };
    for (const corner of BOUNDS_CORNERS) considerBoundary(corner);
    for (const arc of arcs) {
        considerBoundary(arc[0]);
        considerBoundary(arc[arc.length - 1]);
    }
    const orderedBoundary = [...boundaryPoints.values()].sort((a, b) =>
        a.position - b.position
    );
    if (orderedBoundary.length < 4) return null;
    for (let index = 0; index < orderedBoundary.length; index++) {
        const current = orderedBoundary[index].point;
        const next = orderedBoundary[(index + 1) % orderedBoundary.length].point;
        connect(current, next, true);
    }
    for (const arc of arcs) {
        for (let index = 1; index < arc.length; index++) {
            connect(arc[index - 1], arc[index], false);
        }
    }

    const orderedNeighbors = new Map<string, string[]>();
    for (const [key, neighbors] of adjacency) {
        const origin = vertices.get(key)!;
        orderedNeighbors.set(
            key,
            [...neighbors].sort((a, b) => {
                const pointA = vertices.get(a)!;
                const pointB = vertices.get(b)!;
                const angleA = Math.atan2(
                    pointA.latitude - origin.latitude,
                    pointA.longitude - origin.longitude
                );
                const angleB = Math.atan2(
                    pointB.latitude - origin.latitude,
                    pointB.longitude - origin.longitude
                );
                return angleA - angleB;
            })
        );
    }

    const visited = new Set<string>();
    const faces: PartitionFace[] = [];
    for (const start of vertices.keys()) {
        for (const nextStart of orderedNeighbors.get(start) ?? []) {
            if (visited.has(`${start}>${nextStart}`)) continue;
            const ringKeys: string[] = [];
            let previous = start;
            let current = nextStart;
            let closed = false;
            for (let step = 0; step <= allEdges.size * 2 + 2; step++) {
                const directed = `${previous}>${current}`;
                if (visited.has(directed)) break;
                visited.add(directed);
                ringKeys.push(previous);
                const neighbors = orderedNeighbors.get(current);
                if (!neighbors) break;
                const incoming = neighbors.indexOf(previous);
                if (incoming === -1) break;
                const next = neighbors[
                    (incoming - 1 + neighbors.length) % neighbors.length
                ];
                previous = current;
                current = next;
                if (previous === start && current === nextStart) {
                    closed = true;
                    break;
                }
            }
            if (!closed || ringKeys.length < 3) continue;
            const ring = ringKeys.map((key) => vertices.get(key)!);
            const signedArea = ringSignedArea(ring);
            if (!Number.isFinite(signedArea) || signedArea <= 0) continue;

            let side: ThermometerPointSide | null = null;
            for (let index = 0; index < ringKeys.length && side === null; index++) {
                const fromKey = ringKeys[index];
                const toKey = ringKeys[(index + 1) % ringKeys.length];
                const edgeKey = fromKey < toKey
                    ? `${fromKey}|${toKey}`
                    : `${toKey}|${fromKey}`;
                if (!boundaryEdges.has(edgeKey)) continue;
                const from = vertices.get(fromKey)!;
                const to = vertices.get(toKey)!;
                side = sideForBisector(bisector, {
                    longitude: (from.longitude + to.longitude) / 2,
                    latitude: (from.latitude + to.latitude) / 2,
                });
            }
            if (!side) return null;
            faces.push({ side, ring });
        }
    }
    if (faces.length < 2) return null;
    const start = faces.filter((face) => face.side === "start").map((face) => face.ring);
    const finish = faces.filter((face) => face.side === "finish").map((face) => face.ring);
    if (start.length === 0 || finish.length === 0) return null;
    return { start, finish };
}

function facesToArea(rings: readonly CluePoint[][]): Area | null {
    const polygons = rings.map((ring) => polygonArea(ring));
    if (polygons.some((polygon) => polygon === null)) return null;
    const valid = polygons as NonNullable<(typeof polygons)[number]>[];
    if (valid.length === 1) return valid[0];
    return {
        type: "MultiPolygon",
        coordinates: valid.map((polygon) => polygon.coordinates),
    };
}

function ringSignedArea(ring: readonly CluePoint[]): number {
    let twiceArea = 0;
    for (let index = 0; index < ring.length; index++) {
        const current = ring[index];
        const next = ring[(index + 1) % ring.length];
        twiceArea += current.longitude * next.latitude -
            next.longitude * current.latitude;
    }
    return twiceArea / 2;
}

function pointKey(point: CluePoint): string {
    return `${Math.round(point.longitude * DIVIDER_COORDINATE_SCALE)}:` +
        `${Math.round(point.latitude * DIVIDER_COORDINATE_SCALE)}`;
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

    return { start: startArea, finish: finishArea, divider: dividerPoints, dividerArcs: [dividerPoints] };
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
