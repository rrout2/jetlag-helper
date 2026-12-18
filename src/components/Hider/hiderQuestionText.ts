import type { CluePoint } from "../../utils/clues.ts";
import type { HiderPlacementSource } from "../../utils/hiderPlacement.ts";
import type { MapStyleId } from "../../utils/mapStyles.ts";
import type { LocationStatus } from "../../utils/pointPlacement.ts";

export type HiderPinPresentation = {
    state: string;
    title: string;
    detail: string | null;
    point: CluePoint | null;
};

export function formatClueCoordinates(point: CluePoint): string {
    return `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`;
}

export function isQuestionCoordinateLine(line: string): boolean {
    return line.includes("latitude") || line.includes(",");
}

export function basemapLabel(mapStyle: MapStyleId): string {
    return mapStyle === "dark"
        ? "Dark"
        : mapStyle === "light"
          ? "Light"
          : "Streets";
}

export function hiderPinStatus(
    hiderLocation: CluePoint | null,
    candidate: CluePoint | null,
    candidateSource: HiderPlacementSource | null,
    isPlacing: boolean,
    locationStatus: LocationStatus
): HiderPinPresentation {
    if (isPlacing) {
        if (candidate) {
            return {
                state: "candidate",
                title: "Pin candidate",
                detail: candidateSource === "device"
                    ? "Suggested from your device location. Confirm it or adjust it before assistance uses it."
                    : "Placed on the map. Confirm it before assistance uses it.",
                point: candidate,
            };
        }
        if (locationStatus === "locating") {
            return {
                state: "locating",
                title: "Finding your location…",
                detail: "You can place the pin manually on the map while we look for a fix.",
                point: null,
            };
        }
        if (locationStatus === "denied") {
            return {
                state: "denied",
                title: "Location access is off",
                detail: "Place the pin manually on the map.",
                point: null,
            };
        }
        if (locationStatus === "unavailable") {
            return {
                state: "unavailable",
                title: "Location is unavailable",
                detail: "Place the pin manually on the map.",
                point: null,
            };
        }
        return {
            state: "none",
            title: "No pin placed yet",
            detail: "Place the pin on the map.",
            point: null,
        };
    }
    if (hiderLocation) {
        return {
            state: "confirmed",
            title: "Confirmed Hider pin",
            detail: null,
            point: hiderLocation,
        };
    }
    return {
        state: "none",
        title: "No Hider location saved",
        detail: "Set a pin to get map assistance, or answer manually without one.",
        point: null,
    };
}
