import {
    useCallback,
    useLayoutEffect,
    useState,
    type RefObject,
} from "react";
import type { MapMouseEvent, MapRef } from "react-map-gl/mapbox";

import { placementReticleCenter } from "../utils/mapViewport";
import { readMapCenter, readMapPoint } from "../utils/pointPlacement";
import type { HiderLocationController } from "./useHiderLocation";

export type HiderCrosshairOptions = {
    mapRef: RefObject<MapRef | null>;
    panelRef: RefObject<HTMLElement | null>;
    panelOpen: boolean;
    crosshairMode: boolean;
    location: HiderLocationController;
};

export type HiderCrosshairController = {
    adjustingPin: boolean;
    showCrosshair: boolean;
    reticleCenter: { x: number; y: number } | null;
    adjustPlacement: () => void;
    startPlacement: () => void;
    confirmPlacement: () => void;
    cancelPlacement: () => void;
    clearLocation: () => void;
    confirmCrosshair: () => void;
    cancelCrosshair: () => void;
    handleMapClick: (event: MapMouseEvent) => void;
};

/**
 * Owns the Hider's phone crosshair placement state: when the reticle and
 * placement bar are shown, where the reticle sits above the sheet, and how
 * confirm/cancel/adjust transition the private pin placement without changing
 * the confirmed location until explicit confirmation.
 */
export function useHiderCrosshair({
    mapRef,
    panelRef,
    panelOpen,
    crosshairMode,
    location,
}: HiderCrosshairOptions): HiderCrosshairController {
    const {
        candidate,
        isPlacing,
        placeManually,
        startPlacement: startLocationPlacement,
        confirmPlacement: confirmLocationPlacement,
        cancelPlacement: cancelLocationPlacement,
        clearLocation: clearHiderLocation,
    } = location;
    const [adjustingPin, setAdjustingPin] = useState(false);
    const [reticleCenter, setReticleCenter] = useState<{ x: number; y: number } | null>(
        null
    );
    // A prefilled device candidate replaces the initial unconfirmed crosshair.
    // Once the Hider confirms or adjusts manually, the manual candidate is
    // immune to late fixes in useHiderLocation.
    const showCrosshair = panelOpen && isPlacing && crosshairMode &&
        (candidate === null || adjustingPin);

    useLayoutEffect(() => {
        if (!showCrosshair) {
            setReticleCenter(null);
            return;
        }
        const update = () => {
            const sheet = panelRef.current?.getBoundingClientRect();
            const next = placementReticleCenter({
                viewport: {
                    left: 0,
                    top: 0,
                    right: window.innerWidth,
                    bottom: window.innerHeight,
                },
                panel: sheet
                    ? {
                          left: sheet.left,
                          top: sheet.top,
                          right: sheet.right,
                          bottom: sheet.bottom,
                      }
                    : null,
            });
            setReticleCenter((current) =>
                current && current.x === next.x && current.y === next.y
                    ? current
                    : next
            );
        };
        update();
        const observer = new ResizeObserver(update);
        if (panelRef.current) observer.observe(panelRef.current);
        window.addEventListener("resize", update);
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", update);
        };
    }, [showCrosshair, panelRef]);

    const startPlacement = useCallback(() => {
        setAdjustingPin(false);
        startLocationPlacement();
    }, [startLocationPlacement]);

    const confirmPlacement = useCallback(() => {
        confirmLocationPlacement();
        setAdjustingPin(false);
    }, [confirmLocationPlacement]);

    const cancelPlacement = useCallback(() => {
        setAdjustingPin(false);
        cancelLocationPlacement();
    }, [cancelLocationPlacement]);

    const clearLocation = useCallback(() => {
        setAdjustingPin(false);
        clearHiderLocation();
    }, [clearHiderLocation]);

    const adjustPlacement = useCallback(() => setAdjustingPin(true), []);

    const crosshairPoint = useCallback(() => {
        mapRef.current?.stop();
        return reticleCenter
            ? readMapPoint(mapRef.current, reticleCenter)
            : readMapCenter(mapRef.current);
    }, [mapRef, reticleCenter]);

    const confirmCrosshair = useCallback(() => {
        const point = crosshairPoint();
        if (!point) return;
        // The phone crosshair confirm is the explicit pin confirmation.
        placeManually(point);
        confirmLocationPlacement();
        setAdjustingPin(false);
    }, [crosshairPoint, placeManually, confirmLocationPlacement]);

    const cancelCrosshair = useCallback(() => {
        if (adjustingPin) {
            setAdjustingPin(false);
            return;
        }
        cancelLocationPlacement();
    }, [adjustingPin, cancelLocationPlacement]);

    const handleMapClick = useCallback((event: MapMouseEvent) => {
        if (showCrosshair) return;
        if (isPlacing && !crosshairMode) {
            placeManually({
                longitude: event.lngLat.lng,
                latitude: event.lngLat.lat,
            });
        }
    }, [showCrosshair, isPlacing, crosshairMode, placeManually]);

    return {
        adjustingPin,
        showCrosshair,
        reticleCenter,
        adjustPlacement,
        startPlacement,
        confirmPlacement,
        cancelPlacement,
        clearLocation,
        confirmCrosshair,
        cancelCrosshair,
        handleMapClick,
    };
}
