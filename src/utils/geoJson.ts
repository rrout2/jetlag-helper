import type { Area } from "./clues.ts";

/**
 * Validation shared by every persisted geographic payload. The active game and
 * the pending-question queue keep the same polygon shape, so they must agree on
 * what a usable record is.
 */

function isFinitePosition(value: unknown): boolean {
    return Array.isArray(value) && value.length >= 2 && value.every(Number.isFinite);
}

function hasPolygonRings(coordinates: unknown): boolean {
    return Array.isArray(coordinates) && coordinates.length > 0 && coordinates.every((ring) =>
        Array.isArray(ring) && ring.length >= 4 && ring.every(isFinitePosition)
    );
}

export function isArea(value: unknown): value is Area {
    const area = value as Area | null;
    if (area?.type === "Polygon") return hasPolygonRings(area.coordinates);
    return area?.type === "MultiPolygon" &&
        Array.isArray(area.coordinates) && area.coordinates.length > 0 &&
        area.coordinates.every(hasPolygonRings);
}
