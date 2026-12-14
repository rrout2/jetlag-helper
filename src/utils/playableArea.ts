import type { Feature, MultiPolygon, Polygon } from "geojson";

import type { Area } from "./clues.ts";

export const PLAYABLE_AREA_FILE = "data/sf-playable-area.geojson";

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
    return typeof value === "object" && value !== null;
}

function isPosition(value: unknown): value is number[] {
    return Array.isArray(value) &&
        value.length >= 2 &&
        value.every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate));
}

function isLinearRing(value: unknown): value is number[][] {
    if (!Array.isArray(value) || value.length < 4 || !value.every(isPosition)) {
        return false;
    }
    const first = value[0];
    const last = value[value.length - 1];
    return first[0] === last[0] && first[1] === last[1];
}

function hasValidPolygonCoordinates(value: unknown): boolean {
    return Array.isArray(value) && value.length > 0 && value.every(isLinearRing);
}

/**
 * Validate the vendored playable boundary before it reaches deductions or the
 * map. Rejects malformed rings instead of silently measuring a partial city.
 */
export function validatePlayableArea(data: unknown): Area {
    if (!isRecord(data) || data.type !== "Feature" || !isRecord(data.geometry)) {
        throw new Error("Playable area data is not a GeoJSON Feature with geometry.");
    }
    const { geometry } = data;
    if (geometry.type === "Polygon" && hasValidPolygonCoordinates(geometry.coordinates)) {
        return { type: "Polygon", coordinates: geometry.coordinates } as Polygon;
    }
    if (
        geometry.type === "MultiPolygon" &&
        Array.isArray(geometry.coordinates) &&
        geometry.coordinates.length > 0 &&
        geometry.coordinates.every(hasValidPolygonCoordinates)
    ) {
        return {
            type: "MultiPolygon",
            coordinates: geometry.coordinates,
        } as MultiPolygon;
    }
    throw new Error("Playable area geometry is not a valid Polygon or MultiPolygon.");
}

export function playableAreaUrl(baseUrl: string): string {
    return `${baseUrl}${PLAYABLE_AREA_FILE}`;
}

export async function loadPlayableArea(
    url: string,
    fetcher: typeof fetch = fetch
): Promise<Area> {
    const response = await fetcher(url);
    if (!response.ok) {
        throw new Error(
            `Failed to load the playable area from ${url}: ${response.status} ${response.statusText}`.trim()
        );
    }
    return validatePlayableArea((await response.json()) as Feature);
}
