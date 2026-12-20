import { useLayoutEffect, useState, type RefObject } from "react";

import { placementReticleCenter } from "../utils/mapViewport";

/**
 * Keep the phone placement reticle centred in the part of the map left
 * visible by the open panel. Re-measures as the panel resizes or its content
 * changes while a point is being placed.
 */
export function usePlacementReticle({
    active,
    panelRef,
    refreshKey,
}: {
    active: boolean;
    panelRef: RefObject<HTMLElement | null>;
    refreshKey: string;
}) {
    const [reticleCenter, setReticleCenter] = useState<{ x: number; y: number } | null>(
        null
    );

    useLayoutEffect(() => {
        if (!active) return;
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
    }, [active, panelRef, refreshKey]);

    return reticleCenter;
}
