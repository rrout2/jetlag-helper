import { areaBounds, type CluePoint } from "./clues.ts";
import type { HiderAssistance } from "./hiderAssistance.ts";
import type { QuestionContent } from "./shareLinks.ts";

export type MapBounds = [[number, number], [number, number]];

function boundsFromPoints(points: readonly CluePoint[]): MapBounds | null {
    if (points.length === 0) return null;
    let west = Infinity;
    let south = Infinity;
    let east = -Infinity;
    let north = -Infinity;
    for (const point of points) {
        if (!Number.isFinite(point.longitude) || !Number.isFinite(point.latitude)) continue;
        west = Math.min(west, point.longitude);
        east = Math.max(east, point.longitude);
        south = Math.min(south, point.latitude);
        north = Math.max(north, point.latitude);
    }
    if (![west, south, east, north].every(Number.isFinite)) return null;
    if (west === east) {
        west -= 1e-5;
        east += 1e-5;
    }
    if (south === north) {
        south -= 1e-5;
        north += 1e-5;
    }
    return [[west, south], [east, north]];
}

function mergeBounds(first: MapBounds | null, second: MapBounds | null): MapBounds | null {
    if (!first) return second;
    if (!second) return first;
    return [
        [Math.min(first[0][0], second[0][0]), Math.min(first[0][1], second[0][1])],
        [Math.max(first[1][0], second[1][0]), Math.max(first[1][1], second[1][1])],
    ];
}

function questionBounds(
    finalQuestion: QuestionContent,
    assistance: HiderAssistance
): MapBounds | null {
    let bounds: MapBounds | null = null;
    if (finalQuestion.kind === "radar") {
        if (assistance.kind === "radar" && assistance.geometry) {
            bounds = mergeBounds(bounds, areaBounds(assistance.geometry.circle));
        }
        bounds = mergeBounds(
            bounds,
            boundsFromPoints([finalQuestion.center])
        );
    } else if (finalQuestion.kind === "thermometer") {
        bounds = mergeBounds(
            bounds,
            boundsFromPoints([finalQuestion.start, finalQuestion.finish])
        );
    } else if (assistance.kind === "matching") {
        const points: CluePoint[] = [];
        for (const feature of assistance.assistance.features) {
            if (feature.kind === "landmark") {
                points.push(feature.point);
            } else {
                bounds = mergeBounds(bounds, areaBounds(feature.geometry));
            }
        }
        bounds = mergeBounds(bounds, boundsFromPoints(points));
    }
    return bounds;
}

/**
 * Geographic bounds that frame one Hider question together with the pin that
 * currently anchors the placement step. The caller chooses whether that pin is
 * the confirmed location, a device-prefilled candidate or none.
 */
export function hiderMapBounds(
    question: QuestionContent,
    assistance: HiderAssistance,
    fitPin: CluePoint | null
): MapBounds | null {
    const base = questionBounds(question, assistance);
    return mergeBounds(base, boundsFromPoints(fitPin ? [fitPin] : []));
}
