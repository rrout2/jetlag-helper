import type { CluePoint } from "./clues.ts";
import { isGeoPoint } from "./geoPoint.ts";

/**
 * Geometry rules for Thermometer clues.
 *
 * Clues recorded before the geographic rule existed have no geometry version
 * and keep their original projected divider; only an explicit endpoint
 * correction rebuilds them with the current geographic rule.
 */
export const LEGACY_THERMOMETER_GEOMETRY_VERSION = 1;
export const CURRENT_THERMOMETER_GEOMETRY_VERSION = 2;

export type ThermometerGeometryVersion =
    | typeof LEGACY_THERMOMETER_GEOMETRY_VERSION
    | typeof CURRENT_THERMOMETER_GEOMETRY_VERSION;

/** The fixed configuration of a Thermometer clue, kept for later correction. */
export type ThermometerMetadata = {
    start: CluePoint;
    finish: CluePoint;
    target: number;
    /** Missing on legacy clues, which used the original projected divider. */
    geometryVersion?: ThermometerGeometryVersion;
};

function isGeometryVersion(value: unknown): value is ThermometerGeometryVersion {
    return value === LEGACY_THERMOMETER_GEOMETRY_VERSION ||
        value === CURRENT_THERMOMETER_GEOMETRY_VERSION;
}

export function isThermometerMetadata(value: unknown): value is ThermometerMetadata {
    const metadata = value as ThermometerMetadata | null;
    return metadata !== null &&
        typeof metadata === "object" &&
        isGeoPoint(metadata.start) &&
        isGeoPoint(metadata.finish) &&
        typeof metadata.target === "number" &&
        Number.isFinite(metadata.target) &&
        metadata.target > 0 &&
        (metadata.geometryVersion === undefined ||
            isGeometryVersion(metadata.geometryVersion));
}

/** Legacy clues without a version use the original projected divider. */
export function thermometerGeometryVersion(
    metadata: Pick<ThermometerMetadata, "geometryVersion"> | null | undefined
): ThermometerGeometryVersion {
    return metadata?.geometryVersion === CURRENT_THERMOMETER_GEOMETRY_VERSION
        ? CURRENT_THERMOMETER_GEOMETRY_VERSION
        : LEGACY_THERMOMETER_GEOMETRY_VERSION;
}

export function createThermometerMetadata(
    start: CluePoint,
    finish: CluePoint,
    target: number,
    geometryVersion: ThermometerGeometryVersion = CURRENT_THERMOMETER_GEOMETRY_VERSION
): ThermometerMetadata {
    return {
        start: { longitude: start.longitude, latitude: start.latitude },
        finish: { longitude: finish.longitude, latitude: finish.latitude },
        target,
        geometryVersion,
    };
}
