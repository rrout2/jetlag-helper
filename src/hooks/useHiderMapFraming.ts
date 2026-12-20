import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type RefObject,
} from "react";
import type { MapRef } from "react-map-gl/mapbox";

import type { MapBounds } from "../utils/hiderMapBounds";
import { framingPadding } from "../utils/mapViewport";

export type HiderMapFramingOptions = {
    mapRef: RefObject<MapRef | null>;
    panelRef: RefObject<HTMLElement | null>;
    panelOpen: boolean;
    bounds: MapBounds | null;
};

export type HiderMapFramingController = {
    onLoad: () => void;
    onUserInteraction: () => void;
};

/**
 * Fits the Hider question map once the map has loaded, and refits when the
 * target or effective panel/viewport layout changes. A deliberate pan disables
 * automatic refits until the question's target changes; layout changes alone
 * never pull the camera back.
 */
export function useHiderMapFraming({
    mapRef,
    panelRef,
    panelOpen,
    bounds,
}: HiderMapFramingOptions): HiderMapFramingController {
    const lastFitRef = useRef({ target: "", layout: "" });
    const userMovedMap = useRef(false);
    const [mapReady, setMapReady] = useState(false);
    const [layoutVersion, setLayoutVersion] = useState(0);

    const fitKey = bounds
        ? bounds.flat().map((value) => value.toFixed(6)).join(",")
        : "";

    useEffect(() => {
        const bumpLayout = () => setLayoutVersion((version) => version + 1);
        window.addEventListener("resize", bumpLayout);
        const panel = panelRef.current;
        const observer = panel ? new ResizeObserver(bumpLayout) : null;
        if (panel && observer) observer.observe(panel);
        return () => {
            window.removeEventListener("resize", bumpLayout);
            observer?.disconnect();
        };
    }, [panelOpen, panelRef]);

    useEffect(() => {
        if (!mapReady || !bounds || fitKey === "" || !mapRef.current) return;
        const targetChanged = fitKey !== lastFitRef.current.target;
        // A new framed target (including a device candidate that replaces an
        // unconfirmed crosshair) frames once and clears an earlier pan guard.
        if (targetChanged) userMovedMap.current = false;
        if (userMovedMap.current) return;
        const layout = `${panelOpen}:${layoutVersion}:${window.innerWidth}x${window.innerHeight}`;
        if (!targetChanged && layout === lastFitRef.current.layout) return;
        const frame = requestAnimationFrame(() => {
            const map = mapRef.current;
            if (!map) return;
            const rect = panelOpen ? panelRef.current?.getBoundingClientRect() : null;
            const padding = framingPadding({
                viewport: { width: window.innerWidth, height: window.innerHeight },
                panel: rect && rect.width > 0 && rect.height > 0
                    ? {
                          left: rect.left,
                          top: rect.top,
                          right: rect.right,
                          bottom: rect.bottom,
                      }
                    : null,
            });
            map.fitBounds(bounds, {
                padding,
                maxZoom: 15,
                duration: 0,
                // Instant framing has no motion; essential keeps Mapbox's
                // reduced-motion jumpTo path from dropping the fitted camera.
                essential: true,
            });
            lastFitRef.current = { target: fitKey, layout };
        });
        return () => cancelAnimationFrame(frame);
    }, [mapReady, bounds, fitKey, panelOpen, layoutVersion, mapRef, panelRef]);

    const onLoad = useCallback(() => setMapReady(true), []);
    const onUserInteraction = useCallback(() => {
        userMovedMap.current = true;
    }, []);

    return { onLoad, onUserInteraction };
}
