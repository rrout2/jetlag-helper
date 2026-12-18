import type { CluePoint } from "./clues.ts";
import { isGeoPoint } from "./geoPoint.ts";
import type { LocationStatus } from "./pointPlacement.ts";

/**
 * Placement state for the Hider's private pin. A candidate is only a
 * tentative pin; assistance reads the explicitly confirmed Hider location
 * instead. The state machine is independent of React and storage so the
 * geolocation race rules stay easy to verify.
 */

export type HiderPlacementSource = "device" | "manual";
export type HiderLocationFailure = Extract<LocationStatus, "denied" | "unavailable">;

export type HiderPlacementState = {
    /** True while choosing a pin, including after a device request settles. */
    active: boolean;
    /** Tentative pin awaiting explicit confirmation. */
    candidate: CluePoint | null;
    /** Manual choices are immune to later device fixes. */
    candidateSource: HiderPlacementSource | null;
    /** Device-location request state for this placement session. */
    locationStatus: LocationStatus;
    /** Invalidates late results from an earlier request or manual choice. */
    requestId: number;
};

export const IDLE_HIDER_PLACEMENT: HiderPlacementState = {
    active: false,
    candidate: null,
    candidateSource: null,
    locationStatus: "idle",
    requestId: 0,
};

const PERMISSION_DENIED_CODE = 1;

function copyPoint(point: CluePoint): CluePoint {
    return { longitude: point.longitude, latitude: point.latitude };
}

function idleAfter(state: HiderPlacementState): HiderPlacementState {
    return {
        active: false,
        candidate: null,
        candidateSource: null,
        locationStatus: "idle",
        requestId: state.requestId + 1,
    };
}

export type StartedHiderPlacement = {
    state: HiderPlacementState;
    /** Token to match the device request when there is no saved point. */
    locationRequest: number | null;
};

/**
 * Open placement or correction. A saved point starts as the tentative pin and
 * never triggers a device request; without one, the pin waits for a fresh fix.
 * Starting again while already active is a no-op so one fix is requested.
 */
export function beginHiderPlacement(
    state: HiderPlacementState,
    saved: CluePoint | null
): StartedHiderPlacement {
    if (state.active) return { state, locationRequest: null };

    const requestId = state.requestId + 1;
    if (saved !== null && isGeoPoint(saved)) {
        return {
            state: {
                active: true,
                candidate: copyPoint(saved),
                candidateSource: "manual",
                locationStatus: "available",
                requestId,
            },
            locationRequest: null,
        };
    }
    return {
        state: {
            active: true,
            candidate: null,
            candidateSource: null,
            locationStatus: "locating",
            requestId,
        },
        locationRequest: requestId,
    };
}

/** A manual choice always wins over a pending or late device fix. */
export function placeHiderCandidateManually(
    state: HiderPlacementState,
    point: CluePoint
): HiderPlacementState {
    if (!state.active || !isGeoPoint(point)) return state;
    return {
        ...state,
        candidate: copyPoint(point),
        candidateSource: "manual",
        locationStatus: "available",
        requestId: state.requestId + 1,
    };
}

/** Accept the one-shot device fix only if it still matches this session. */
export function receiveHiderLocationFix(
    state: HiderPlacementState,
    requestId: number,
    point: CluePoint
): HiderPlacementState {
    if (
        !state.active ||
        state.requestId !== requestId ||
        state.locationStatus !== "locating" ||
        state.candidate !== null ||
        state.candidateSource === "manual" ||
        !isGeoPoint(point)
    ) {
        return state;
    }
    return {
        ...state,
        candidate: copyPoint(point),
        candidateSource: "device",
        locationStatus: "available",
    };
}

/** Record a denied or unavailable fix without disturbing a manual choice. */
export function failHiderLocationFix(
    state: HiderPlacementState,
    requestId: number,
    failure: HiderLocationFailure
): HiderPlacementState {
    if (
        !state.active ||
        state.requestId !== requestId ||
        state.locationStatus !== "locating" ||
        state.candidate !== null ||
        state.candidateSource === "manual"
    ) {
        return state;
    }
    return { ...state, locationStatus: failure };
}

export type ConfirmedHiderPlacement = {
    state: HiderPlacementState;
    /** The point to save, or null when there is no valid tentative pin. */
    confirmed: CluePoint | null;
};

/** Explicitly confirm the tentative pin; selecting a pin never saves one. */
export function confirmHiderPlacement(
    state: HiderPlacementState
): ConfirmedHiderPlacement {
    if (!state.active || state.candidate === null || !isGeoPoint(state.candidate)) {
        return { state, confirmed: null };
    }
    return {
        state: idleAfter(state),
        confirmed: copyPoint(state.candidate),
    };
}

/** Discard the tentative pin and ignore any late device result. */
export function cancelHiderPlacement(state: HiderPlacementState): HiderPlacementState {
    if (!state.active) return state;
    return idleAfter(state);
}

export function locationFailureStatus(error: unknown): HiderLocationFailure {
    const code = typeof error === "object" && error !== null && "code" in error
        ? (error as { code?: unknown }).code
        : undefined;
    return code === PERMISSION_DENIED_CODE ? "denied" : "unavailable";
}

export type HiderLocationRequest = () => Promise<CluePoint>;

export type HiderLocationRequestHandlers = {
    onPoint: (point: CluePoint) => void;
    onFailure: (failure: HiderLocationFailure) => void;
};

/**
 * Wrap one device-location request for the hook. Cancellation stops callbacks
 * after a manual choice, cancel, confirmation or unmount; the placement state
 * also checks its request token as a second guard.
 */
export function requestHiderLocationFix(
    request: HiderLocationRequest,
    { onPoint, onFailure }: HiderLocationRequestHandlers
): () => void {
    let cancelled = false;
    Promise.resolve()
        .then(request)
        .then(
            (point) => {
                if (cancelled) return;
                if (!isGeoPoint(point)) {
                    onFailure("unavailable");
                    return;
                }
                onPoint(copyPoint(point));
            },
            (error: unknown) => {
                if (!cancelled) onFailure(locationFailureStatus(error));
            }
        );
    return () => {
        cancelled = true;
    };
}
