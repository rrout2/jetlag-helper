import type { FeatureCollection } from "geojson";

export const SUPERVISOR_DISTRICT_COUNT = 11;

// Vendored from DataSF "Current Supervisor Districts" (hcgx-vtsb).
// See public/data/SOURCE.md for provenance, license, and refresh steps.
const DATA_FILE = "data/sf-supervisor-districts.geojson";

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

function hasValidGeometry(value: unknown): boolean {
    if (!isRecord(value)) return false;
    if (value.type === "Polygon") {
        return hasValidPolygonCoordinates(value.coordinates);
    }
    if (value.type === "MultiPolygon") {
        return Array.isArray(value.coordinates) &&
            value.coordinates.length > 0 &&
            value.coordinates.every(hasValidPolygonCoordinates);
    }
    return false;
}

function districtNumber(properties: UnknownRecord): number | null {
    const value = properties.sup_dist_num;
    const number = typeof value === "number"
        ? value
        : typeof value === "string" ? Number(value) : Number.NaN;
    return Number.isInteger(number) &&
        number >= 1 &&
        number <= SUPERVISOR_DISTRICT_COUNT
        ? number
        : null;
}

/**
 * Validate the vendored district collection before it reaches the map.
 * Throws on a malformed file instead of silently rendering partial districts.
 */
export function validateSupervisorDistricts(data: unknown): FeatureCollection {
    if (!isRecord(data) || data.type !== "FeatureCollection" || !Array.isArray(data.features)) {
        throw new Error("Supervisor district data is not a GeoJSON FeatureCollection.");
    }
    if (data.features.length !== SUPERVISOR_DISTRICT_COUNT) {
        throw new Error(
            `Expected ${SUPERVISOR_DISTRICT_COUNT} supervisor districts, found ${data.features.length}.`
        );
    }

    const seen = new Set<number>();
    for (const [index, feature] of data.features.entries()) {
        if (!isRecord(feature) || feature.type !== "Feature" ||
            !isRecord(feature.properties) || !hasValidGeometry(feature.geometry)) {
            throw new Error(`Supervisor district feature ${index} is malformed.`);
        }
        const number = districtNumber(feature.properties);
        if (number === null) {
            throw new Error(`Supervisor district feature ${index} has an invalid district number.`);
        }
        if (seen.has(number)) {
            throw new Error(`Supervisor district ${number} appears more than once.`);
        }
        seen.add(number);
    }

    return data as unknown as FeatureCollection;
}

export function supervisorDistrictsUrl(baseUrl: string): string {
    return `${baseUrl}${DATA_FILE}`;
}

export async function loadSupervisorDistricts(
    url: string,
    fetcher: typeof fetch = fetch
): Promise<FeatureCollection> {
    const response = await fetcher(url);
    if (!response.ok) {
        throw new Error(
            `Failed to load supervisor districts from ${url}: ${response.status} ${response.statusText}`.trim()
        );
    }
    return validateSupervisorDistricts(await response.json());
}
