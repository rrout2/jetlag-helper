import { useCallback, useEffect, useRef, useState } from "react";
import type { CluePoint } from "../utils/clues.ts";
import { isGeoPoint } from "../utils/geoPoint.ts";
import {
    clearHiderLocation,
    loadHiderLocation,
    saveHiderLocation,
} from "../utils/hiderLocation.ts";
import {
    IDLE_HIDER_PLACEMENT,
    beginHiderPlacement,
    cancelHiderPlacement,
    confirmHiderPlacement,
    failHiderLocationFix,
    placeHiderCandidateManually,
    receiveHiderLocationFix,
    requestHiderLocationFix,
    type HiderLocationRequest,
    type HiderPlacementSource,
    type HiderPlacementState,
} from "../utils/hiderPlacement.ts";
import {
    requestCurrentPoint,
    type LocationStatus,
} from "../utils/pointPlacement.ts";

export type HiderLocationController = {
    /** Confirmed fixed point used for assistance; survives reloads and links. */
    hiderLocation: CluePoint | null;
    /** Tentative pin; never drives a suggestion or leaves the device. */
    candidate: CluePoint | null;
    candidateSource: HiderPlacementSource | null;
    isPlacing: boolean;
    /** Device-location state for the current placement session. */
    locationStatus: LocationStatus;
    canConfirmPlacement: boolean;
    /** Begin placement, or correction prefilled from the saved point. */
    startPlacement: () => void;
    /** Place or adjust the tentative pin; wins over a late device fix. */
    placeManually: (point: CluePoint) => void;
    /** Persist the tentative pin as the confirmed Hider location. */
    confirmPlacement: () => void;
    /** Discard the tentative pin and keep the confirmed point unchanged. */
    cancelPlacement: () => void;
    /** Remove the confirmed point so the next question offers a fresh default. */
    clearLocation: () => void;
};

/**
 * The Hider's private location and pin placement seam. Only an explicitly
 * confirmed point is stored; a device fix is merely a prefilled candidate and
 * later fixes cannot move either a manual choice or a confirmed point.
 */
export function useHiderLocation(
    requestPoint: HiderLocationRequest = requestCurrentPoint
): HiderLocationController {
    const [hiderLocation, setHiderLocation] = useState<CluePoint | null>(
        loadHiderLocation
    );
    const [placement, setPlacement] = useState<HiderPlacementState>(
        IDLE_HIDER_PLACEMENT
    );
    const locationRef = useRef<CluePoint | null>(hiderLocation);
    const placementRef = useRef<HiderPlacementState>(IDLE_HIDER_PLACEMENT);
    const requestRef = useRef(requestPoint);
    const mountedRef = useRef(true);
    const cancelRequestRef = useRef<(() => void) | null>(null);

    useEffect(() => {
        requestRef.current = requestPoint;
    });

    const stopRequest = useCallback(() => {
        cancelRequestRef.current?.();
        cancelRequestRef.current = null;
    }, []);

    const updatePlacement = useCallback((next: HiderPlacementState) => {
        placementRef.current = next;
        setPlacement(next);
    }, []);

    useEffect(() => {
        mountedRef.current = true;
        // Leave a pending request alone on cleanup: callbacks check this flag,
        // and StrictMode's effect replay reuses the same request.
        return () => {
            mountedRef.current = false;
        };
    }, []);

    const startPlacement = useCallback(() => {
        if (placementRef.current.active) return;
        stopRequest();
        const started = beginHiderPlacement(
            placementRef.current,
            locationRef.current
        );
        updatePlacement(started.state);
        if (started.locationRequest === null) return;

        const requestId = started.locationRequest;
        cancelRequestRef.current = requestHiderLocationFix(requestRef.current, {
            onPoint: (point) => {
                if (!mountedRef.current) return;
                cancelRequestRef.current = null;
                updatePlacement(receiveHiderLocationFix(
                    placementRef.current,
                    requestId,
                    point
                ));
            },
            onFailure: (failure) => {
                if (!mountedRef.current) return;
                cancelRequestRef.current = null;
                updatePlacement(failHiderLocationFix(
                    placementRef.current,
                    requestId,
                    failure
                ));
            },
        });
    }, [stopRequest, updatePlacement]);

    const placeManually = useCallback((point: CluePoint) => {
        if (!placementRef.current.active || !isGeoPoint(point)) return;
        stopRequest();
        updatePlacement(placeHiderCandidateManually(placementRef.current, point));
    }, [stopRequest, updatePlacement]);

    const confirmPlacement = useCallback(() => {
        const result = confirmHiderPlacement(placementRef.current);
        if (result.confirmed === null) return;
        stopRequest();
        saveHiderLocation(result.confirmed);
        locationRef.current = result.confirmed;
        setHiderLocation(result.confirmed);
        updatePlacement(result.state);
    }, [stopRequest, updatePlacement]);

    const cancelPlacement = useCallback(() => {
        if (!placementRef.current.active) return;
        stopRequest();
        updatePlacement(cancelHiderPlacement(placementRef.current));
    }, [stopRequest, updatePlacement]);

    const clearLocation = useCallback(() => {
        stopRequest();
        clearHiderLocation();
        locationRef.current = null;
        setHiderLocation(null);
        updatePlacement(cancelHiderPlacement(placementRef.current));
    }, [stopRequest, updatePlacement]);

    return {
        hiderLocation,
        candidate: placement.candidate,
        candidateSource: placement.candidateSource,
        isPlacing: placement.active,
        locationStatus: placement.locationStatus,
        canConfirmPlacement: placement.active && placement.candidate !== null,
        startPlacement,
        placeManually,
        confirmPlacement,
        cancelPlacement,
        clearLocation,
    };
}
