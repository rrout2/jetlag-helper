export type ScreenRect = {
    left: number;
    top: number;
    right: number;
    bottom: number;
};

export type ScreenOffset = {
    x: number;
    y: number;
};

type RevealOptions = {
    /** Bounds of the pin, in the same coordinate space as the panel and viewport. */
    marker: ScreenRect;
    /** Bounds of the open panel, or null when no panel is covering the map. */
    panel?: ScreenRect | null;
    /** Bounds of the map viewport. */
    viewport: ScreenRect;
    /** Keep the pin this far inside the viewport edges. */
    margin?: number;
    /** Keep the pin this far away from the panel edges. */
    gap?: number;
};

const DEFAULT_MARGIN = 8;
const DEFAULT_GAP = 8;
const EPSILON = 1e-6;

function translate(rect: ScreenRect, x: number, y: number): ScreenRect {
    return {
        left: rect.left + x,
        top: rect.top + y,
        right: rect.right + x,
        bottom: rect.bottom + y,
    };
}

// Grow the panel by the gap so a pin touching its edge still counts as covered.
function overlapsPanel(rect: ScreenRect, panel: ScreenRect, gap: number): boolean {
    return rect.left < panel.right + gap &&
        rect.right > panel.left - gap &&
        rect.top < panel.bottom + gap &&
        rect.bottom > panel.top - gap;
}

function axisFit(start: number, end: number, min: number, max: number): number {
    if (start < min) return min - start;
    if (end > max) return max - end;
    return 0;
}

function viewportFit(rect: ScreenRect, viewport: ScreenRect, margin: number): ScreenOffset {
    return {
        x: axisFit(
            rect.left,
            rect.right,
            viewport.left + margin,
            viewport.right - margin
        ),
        y: axisFit(
            rect.top,
            rect.bottom,
            viewport.top + margin,
            viewport.bottom - margin
        ),
    };
}

function isInsideViewport(
    rect: ScreenRect,
    viewport: ScreenRect,
    margin: number
): boolean {
    return rect.left >= viewport.left + margin - EPSILON &&
        rect.right <= viewport.right - margin + EPSILON &&
        rect.top >= viewport.top + margin - EPSILON &&
        rect.bottom <= viewport.bottom - margin + EPSILON;
}

function displacement({ x, y }: ScreenOffset): number {
    return Math.hypot(x, y);
}

/**
 * Finds the smallest pan that keeps a pin fully inside the viewport and clear
 * of an open panel. Coordinates are screen pixels; the caller applies the
 * offset to the camera rather than changing the pin's geographic position.
 */
export function revealOffset({
    marker,
    panel = null,
    viewport,
    margin = DEFAULT_MARGIN,
    gap = DEFAULT_GAP,
}: RevealOptions): ScreenOffset {
    const fit = viewportFit(marker, viewport, margin);
    if (!panel) return fit;

    // The viewport correction may already have moved the pin out of the panel.
    if (!overlapsPanel(translate(marker, fit.x, fit.y), panel, gap)) return fit;

    // A pin can only be clear of the panel by separating on one axis. For each
    // axis, align the closest pin edge with the panel, then use the minimal
    // viewport correction on the other axis.
    const candidates: ScreenOffset[] = [
        { x: panel.right + gap - marker.left, y: fit.y },
        { x: panel.left - gap - marker.right, y: fit.y },
        { x: fit.x, y: panel.bottom + gap - marker.top },
        { x: fit.x, y: panel.top - gap - marker.bottom },
    ];

    const feasible = candidates.filter((candidate) => {
        const rect = translate(marker, candidate.x, candidate.y);
        return isInsideViewport(rect, viewport, margin) &&
            !overlapsPanel(rect, panel, gap);
    });
    if (feasible.length > 0) {
        return feasible.reduce((best, candidate) =>
            displacement(candidate) < displacement(best) ? candidate : best
        );
    }

    // The panel leaves no fully visible space (for example a landscape phone
    // with a tall panel). Panning cannot solve that, so only apply the
    // viewport correction instead of moving the map for no benefit.
    return fit;
}

const RETICLE_TOP_INSET = 28;

export type FitPadding = {
    top: number;
    right: number;
    bottom: number;
    left: number;
};

const WIDE_LAYOUT_MIN_WIDTH = 720;
const FRAME_TOP_MARGIN = 64;
const FRAME_BOTTOM_MARGIN = 64;
const FRAME_LEFT_MARGIN = 24;
// Marker labels are anchored to the right of their point and are not part of
// the geographic bounds, so reserve room for the longest visible label.
const FRAME_RIGHT_LABEL_SPACE = 160;
const FRAME_PANEL_GAP = 16;
const MAX_PANEL_WIDTH_FRACTION = 0.55;
const MAX_PANEL_HEIGHT_FRACTION = 0.7;

/**
 * Mapbox fitBounds padding that keeps the question's geographic features and
 * pin in the map area left uncovered by the open Hider panel.
 */
export function framingPadding({
    viewport,
    panel = null,
}: {
    viewport: { width: number; height: number };
    panel?: ScreenRect | null;
}): FitPadding {
    const padding: FitPadding = {
        top: FRAME_TOP_MARGIN,
        right: FRAME_RIGHT_LABEL_SPACE,
        bottom: FRAME_BOTTOM_MARGIN,
        left: FRAME_LEFT_MARGIN,
    };
    if (!panel || panel.right <= panel.left || panel.bottom <= panel.top) {
        return padding;
    }
    if (viewport.width >= WIDE_LAYOUT_MIN_WIDTH) {
        padding.left = Math.min(
            Math.max(FRAME_LEFT_MARGIN, panel.right + FRAME_PANEL_GAP),
            Math.floor(viewport.width * MAX_PANEL_WIDTH_FRACTION)
        );
        return padding;
    }
    padding.bottom = Math.min(
        Math.max(FRAME_LEFT_MARGIN, viewport.height - panel.top + FRAME_PANEL_GAP),
        Math.floor(viewport.height * MAX_PANEL_HEIGHT_FRACTION)
    );
    return padding;
}

export type ReticleViewport = {
    viewport: ScreenRect;
    /** The open sheet, or null when no sheet covers the map. */
    panel?: ScreenRect | null;
    /** Keep the reticle clear of the top edge and the sheet. */
    topInset?: number;
    gap?: number;
};

/**
 * Centre of the map visible above the open sheet. The phone reticle sits here
 * so it stays clear of the sheet while its confirm controls stay on screen.
 */
export function placementReticleCenter({
    viewport,
    panel = null,
    topInset = RETICLE_TOP_INSET,
    gap = DEFAULT_GAP,
}: ReticleViewport): { x: number; y: number } {
    const minY = viewport.top + topInset;
    const panelLimit = panel ? panel.top - gap : viewport.bottom - topInset;
    const maxY = Math.max(minY, Math.min(panelLimit, viewport.bottom - topInset));
    return {
        x: viewport.left + (viewport.right - viewport.left) / 2,
        y: minY + (maxY - minY) / 2,
    };
}
