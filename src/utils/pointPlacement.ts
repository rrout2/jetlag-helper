import { useCallback, useEffect, useRef, useState } from "react";
import type { MapRef } from "react-map-gl/mapbox";
import type { CluePoint } from "./clues.ts";

/**
 * Shared point-placement seam for every question type:
 * - a GPS fix is captured once when a question opens,
 * - a manual crosshair or map click always wins over a later fix,
 * - phones confirm a crosshair while desktop clicks the map.
 */

export type LocationStatus =
    | "idle"
    | "locating"
    | "available"
    | "denied"
    | "unavailable";

export const LOCATION_TIMEOUT_MS = 8_000;
export const CROSSHAIR_VIEWPORT_QUERY = "(max-width: 719px)";

const PERMISSION_DENIED = 1;

export function pointFromPosition(coords: {
    longitude: number;
    latitude: number;
}): CluePoint {
    return { longitude: coords.longitude, latitude: coords.latitude };
}

/** The human-readable center of the viewport, used by the phone crosshair. */
export function readMapCenter(
    map: Pick<MapRef, "getCenter"> | null | undefined
): CluePoint | null {
    const center = map?.getCenter();
    if (!center || !Number.isFinite(center.lng) || !Number.isFinite(center.lat)) {
        return null;
    }
    return { longitude: center.lng, latitude: center.lat };
}

/** The geographic point under a screen position, used by the phone reticle. */
export function readMapPoint(
    map: Pick<MapRef, "getContainer" | "unproject"> | null | undefined,
    screen: { x: number; y: number }
): CluePoint | null {
    if (!map) return null;
    const bounds = map.getContainer().getBoundingClientRect();
    const point = map.unproject([screen.x - bounds.left, screen.y - bounds.top]);
    if (!Number.isFinite(point?.lng) || !Number.isFinite(point?.lat)) {
        return null;
    }
    return { longitude: point.lng, latitude: point.lat };
}

export function matchesMedia(query: string): boolean {
    return typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia(query).matches;
}

export function useMediaQuery(query: string): boolean {
    const [matches, setMatches] = useState(() => matchesMedia(query));

    useEffect(() => {
        if (typeof window.matchMedia !== "function") return;
        const media = window.matchMedia(query);
        const update = () => setMatches(media.matches);
        update();
        media.addEventListener("change", update);
        return () => media.removeEventListener("change", update);
    }, [query]);

    return matches;
}

export function prefersCrosshairPlacement(): boolean {
    return matchesMedia(CROSSHAIR_VIEWPORT_QUERY);
}

export function useCrosshairPlacement(): boolean {
    return useMediaQuery(CROSSHAIR_VIEWPORT_QUERY);
}

/** Reserve a full key below compact sheets only where the map retains space.
 * The 720px split matches App.module.css and SeekerPanel.module.css. Keep those
 * layout breakpoints in sync; the rendered boundary regression exercises both.
 */
export const FLOATING_CLOSE_GEOMETRY_QUERY =
    "(min-width: 720px) and (min-height: 500px), (max-width: 719px) and (min-height: 880px)";

export const FLOATING_CLOSE_PICKER_GEOMETRY_QUERY =
    "(min-width: 720px) and (min-height: 500px), (max-width: 719px) and (min-height: 844px)";

export function useFloatingCloseGeometry(isPicker = false): boolean {
    const standard = useMediaQuery(FLOATING_CLOSE_GEOMETRY_QUERY);
    const picker = useMediaQuery(FLOATING_CLOSE_PICKER_GEOMETRY_QUERY);
    return isPicker ? picker : standard;
}

/** Phone-width layout; shared by the bottom sheet and compact controls. */
export const NARROW_VIEWPORT_QUERY = "(max-width: 719px)";

export function useNarrowViewport(): boolean {
    return useMediaQuery(NARROW_VIEWPORT_QUERY);
}

/**
 * Short phone viewports where the Matching category grid must page instead of
 * scrolling inside the guided sheet.
 */
export const NARROW_SHORT_VIEWPORT_QUERY =
    "(max-width: 719px) and (max-height: 780px)";

export function useNarrowShortViewport(): boolean {
    return useMediaQuery(NARROW_SHORT_VIEWPORT_QUERY);
}

export function requestCurrentPoint(
    timeoutMs = LOCATION_TIMEOUT_MS
): Promise<CluePoint> {
    return new Promise((resolve, reject) => {
        if (typeof navigator === "undefined" || !navigator.geolocation) {
            reject({ code: PERMISSION_DENIED, message: "Location is unavailable." });
            return;
        }
        navigator.geolocation.getCurrentPosition(
            (position) =>
                resolve(
                    pointFromPosition({
                        longitude: position.coords.longitude,
                        latitude: position.coords.latitude,
                    })
                ),
            (error) => reject(error),
            { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 }
        );
    });
}

export type LiveLocation = {
    point: CluePoint | null;
    status: LocationStatus;
};

/**
 * Watch the seeker's position while a live walk is active. Unlike the
 * one-shot opening capture, this deliberately subscribes to later fixes and
 * re-subscribes after a reload. The watch is removed when the walk ends.
 */
export function useLiveLocation(active: boolean): LiveLocation {
    const [point, setPoint] = useState<CluePoint | null>(null);
    const [status, setStatus] = useState<LocationStatus>("idle");

    useEffect(() => {
        if (!active) {
            setPoint(null);
            setStatus("idle");
            return;
        }
        if (typeof navigator === "undefined" || !navigator.geolocation) {
            setStatus("unavailable");
            return;
        }
        setStatus("locating");
        const watch = navigator.geolocation.watchPosition(
            (position) => {
                setPoint(pointFromPosition(position.coords));
                setStatus("available");
            },
            (error) => {
                setStatus(error?.code === PERMISSION_DENIED ? "denied" : "unavailable");
            },
            { enableHighAccuracy: true, maximumAge: 0 }
        );
        return () => navigator.geolocation.clearWatch(watch);
    }, [active]);

    return { point, status };
}

export type OpeningLocation = {
    status: LocationStatus;
    /** Call when a fresh question replaces the current one. */
    reset: () => void;
};

/**
 * Capture one available location when a question opens. The request is
 * cancelled when the seeker places a point manually, so a delayed fix cannot
 * overwrite their choice. Later fixes are deliberately never subscribed to.
 */
export function useOpeningLocation({
    active,
    session,
    hasPoint,
    knownPoint,
    onLocated,
}: {
    active: boolean;
    session: number;
    hasPoint: boolean;
    knownPoint: CluePoint | null;
    onLocated: (point: CluePoint) => void;
}): OpeningLocation {
    const [status, setStatus] = useState<LocationStatus>("idle");
    const captured = useRef(false);
    const latest = useRef({ knownPoint, onLocated });

    useEffect(() => {
        latest.current = { knownPoint, onLocated };
    });

    const reset = useCallback(() => {
        captured.current = false;
        setStatus("idle");
    }, []);

    useEffect(() => {
        if (!active) {
            captured.current = false;
            setStatus("idle");
            return;
        }
        if (hasPoint) {
            captured.current = true;
            setStatus("available");
            return;
        }
        if (captured.current) return;
        captured.current = true;
        let cancelled = false;

        const known = latest.current.knownPoint;
        if (known) {
            latest.current.onLocated(known);
            setStatus("available");
            return;
        }

        setStatus("locating");
        requestCurrentPoint().then(
            (point) => {
                if (cancelled) return;
                latest.current.onLocated(point);
                setStatus("available");
            },
            (error: { code?: number }) => {
                if (cancelled) return;
                setStatus(error?.code === PERMISSION_DENIED ? "denied" : "unavailable");
            }
        );

        return () => {
            cancelled = true;
        };
    }, [active, session, hasPoint]);

    // The first render after opening the form happens before the effect runs.
    // Report the pending capture immediately instead of flashing "idle".
    const effectiveStatus: LocationStatus =
        active && hasPoint
            ? "available"
            : active && status === "idle"
                ? "locating"
                : status;

    return { status: effectiveStatus, reset };
}
