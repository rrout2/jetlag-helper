import type { CluePoint } from "../../utils/clues.ts";
import type { HiderPlacementSource } from "../../utils/hiderPlacement.ts";
import type { MapStyleId } from "../../utils/mapStyles.ts";
import type { QuestionContent } from "../../utils/shareLinks.ts";
import type { LocationStatus } from "../../utils/pointPlacement.ts";

export type HiderPinPresentation = {
    state: string;
    title: string;
    detail: string | null;
    point: CluePoint | null;
};

/** One short, plain-language question for the sheet heading. */
export function hiderShortQuestion(question: QuestionContent): string {
    if (question.kind === "radar") {
        return `Inside the ${question.radiusMiles}-mile radar?`;
    }
    if (question.kind === "matching") {
        return question.selection.type === "district"
            ? `Is your district ${question.selection.name}?`
            : `Is ${question.selection.name} your nearest match?`;
    }
    return "Are you closer to the finish?";
}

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
                    ? "From your device location."
                    : "Placed on the map.",
                point: candidate,
            };
        }
        if (locationStatus === "locating") {
            return {
                state: "locating",
                title: "Finding your location…",
                detail: "Or place the pin manually on the map.",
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
        detail: "Set a pin for map help, or answer manually.",
        point: null,
    };
}
