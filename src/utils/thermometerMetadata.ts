import type { CluePoint } from "./clues.ts";
import { isGeoPoint } from "./geoPoint.ts";

/** The fixed configuration of a Thermometer clue, kept for later correction. */
export type ThermometerMetadata = {
    start: CluePoint;
    finish: CluePoint;
    target: number;
};

export function isThermometerMetadata(value: unknown): value is ThermometerMetadata {
    const metadata = value as ThermometerMetadata | null;
    return metadata !== null &&
        typeof metadata === "object" &&
        isGeoPoint(metadata.start) &&
        isGeoPoint(metadata.finish) &&
        typeof metadata.target === "number" &&
        Number.isFinite(metadata.target) &&
        metadata.target > 0;
}

export function createThermometerMetadata(
    start: CluePoint,
    finish: CluePoint,
    target: number
): ThermometerMetadata {
    return {
        start: { longitude: start.longitude, latitude: start.latitude },
        finish: { longitude: finish.longitude, latitude: finish.latitude },
        target,
    };
}
