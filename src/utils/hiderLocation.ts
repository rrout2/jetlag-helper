import type { CluePoint } from "./clues.ts";
import { isGeoPoint } from "./geoPoint.ts";
import { readStoredJson } from "./localJson.ts";

/**
 * The Hider's confirmed location: the fixed, private point assistance uses.
 * It lives under its own key, apart from Seeker games and archives, so a new
 * game, reload or question link keeps the same point until the Hider changes
 * or clears it. Only an explicitly confirmed point is ever written here.
 */
export const HIDER_LOCATION_STORAGE_KEY = "jetlag-helper-hider-location";

export function loadHiderLocation(): CluePoint | null {
    const stored = readStoredJson(HIDER_LOCATION_STORAGE_KEY);
    return isGeoPoint(stored)
        ? { longitude: stored.longitude, latitude: stored.latitude }
        : null;
}

export function saveHiderLocation(point: CluePoint): void {
    if (!isGeoPoint(point)) {
        console.error("Refusing to save an invalid Hider location:", point);
        return;
    }
    try {
        localStorage.setItem(HIDER_LOCATION_STORAGE_KEY, JSON.stringify({
            longitude: point.longitude,
            latitude: point.latitude,
        }));
    } catch (error) {
        console.error("Failed to save the Hider location:", error);
    }
}

export function clearHiderLocation(): void {
    try {
        localStorage.removeItem(HIDER_LOCATION_STORAGE_KEY);
    } catch (error) {
        console.error("Failed to clear the Hider location:", error);
    }
}
