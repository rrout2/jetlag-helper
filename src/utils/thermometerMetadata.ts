import type { CluePoint } from "./clues.ts";

/** The fixed configuration of a Thermometer clue, kept for later correction. */
export type ThermometerMetadata = {
    start: CluePoint;
    finish: CluePoint;
    target: number;
};

function isPoint(value: unknown): value is CluePoint {
    const point = value as CluePoint | null;
    return point !== null &&
        typeof point === "object" &&
        Number.isFinite(point.longitude) &&
        Number.isFinite(point.latitude);
}

export function isThermometerMetadata(value: unknown): value is ThermometerMetadata {
    const metadata = value as ThermometerMetadata | null;
    return metadata !== null &&
        typeof metadata === "object" &&
        isPoint(metadata.start) &&
        isPoint(metadata.finish) &&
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
