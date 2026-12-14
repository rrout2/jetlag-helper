/**
 * Shared coordinate validation for every saved point.
 *
 * Drafts, pending questions, live walks and the active game all copy points
 * from GPS, the map or a previous save. One validator keeps a hand-edited or
 * partially written record from restoring a point that no map can render.
 */

export const MAX_LONGITUDE = 180;
export const MAX_LATITUDE = 90;

export type GeoPoint = {
    longitude: number;
    latitude: number;
};

export function isValidLongitude(value: unknown): value is number {
    return typeof value === "number" &&
        Number.isFinite(value) &&
        value >= -MAX_LONGITUDE &&
        value <= MAX_LONGITUDE;
}

export function isValidLatitude(value: unknown): value is number {
    return typeof value === "number" &&
        Number.isFinite(value) &&
        value >= -MAX_LATITUDE &&
        value <= MAX_LATITUDE;
}

export function isGeoPoint(value: unknown): value is GeoPoint {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        return false;
    }
    const point = value as Partial<GeoPoint>;
    return isValidLongitude(point.longitude) && isValidLatitude(point.latitude);
}
