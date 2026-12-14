import type { CluePoint } from "./clues.ts";
import {
    parseThermometerTarget,
    thermometerDistanceMiles,
} from "./thermometerQuestion.ts";

/**
 * A live Thermometer walk, kept apart from the single question-draft slot.
 *
 * The start is captured once. While the finish comes from GPS it follows the
 * seeker's live position; a manual correction wins over later fixes. The
 * finish must be explicitly confirmed before the walk can be answered, so GPS
 * drift alone can never record a clue. The walk survives closing the panel,
 * asking another question, reloading and archiving until it is cancelled or
 * completed.
 */
export const ACTIVE_WALK_STORAGE_KEY = "jetlag-helper-active-walk";

export type WalkFinishSource = "live" | "manual";

export type ActiveWalk = {
    start: CluePoint;
    /** Target distance in miles, kept as the field's string for the picker. */
    target: string;
    finish: CluePoint | null;
    /** A manual correction must not be overwritten by the next GPS fix. */
    finishSource: WalkFinishSource;
    finishConfirmed: boolean;
};

function isCluePoint(value: unknown): value is CluePoint {
    const point = value as CluePoint | null;
    return point !== null &&
        typeof point === "object" &&
        Number.isFinite(point.longitude) &&
        Number.isFinite(point.latitude) &&
        Math.abs(point.latitude) <= 90;
}

export function isActiveWalk(value: unknown): value is ActiveWalk {
    const walk = value as Partial<ActiveWalk> | null;
    return Boolean(
        walk &&
            typeof walk === "object" &&
            isCluePoint(walk.start) &&
            typeof walk.target === "string" &&
            (walk.finish === null || isCluePoint(walk.finish)) &&
            (walk.finishSource === "live" || walk.finishSource === "manual") &&
            typeof walk.finishConfirmed === "boolean"
    );
}

export function loadActiveWalk(): ActiveWalk | null {
    try {
        const raw = localStorage.getItem(ACTIVE_WALK_STORAGE_KEY);
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        return isActiveWalk(parsed) ? parsed : null;
    } catch (error) {
        console.error("Failed to load the active walk:", error);
        return null;
    }
}

export function saveActiveWalk(walk: ActiveWalk): void {
    try {
        localStorage.setItem(ACTIVE_WALK_STORAGE_KEY, JSON.stringify(walk));
    } catch (error) {
        console.error("Failed to save the active walk:", error);
    }
}

export function clearActiveWalk(): void {
    try {
        localStorage.removeItem(ACTIVE_WALK_STORAGE_KEY);
    } catch (error) {
        console.error("Failed to clear the active walk:", error);
    }
}

export function sameActiveWalk(a: ActiveWalk | null, b: ActiveWalk | null): boolean {
    if (a === null || b === null) return a === b;
    return samePoint(a.start, b.start) &&
        samePoint(a.finish, b.finish) &&
        a.target === b.target &&
        a.finishSource === b.finishSource &&
        a.finishConfirmed === b.finishConfirmed;
}

function samePoint(a: CluePoint | null, b: CluePoint | null): boolean {
    if (a === null || b === null) return a === b;
    return a.longitude === b.longitude && a.latitude === b.latitude;
}

export function walkTargetMiles(walk: ActiveWalk): number | null {
    return parseThermometerTarget(walk.target);
}

/** Straight-line displacement from the fixed start, not route length. */
export function walkProgressMiles(walk: ActiveWalk): number | null {
    if (!walk.finish) return null;
    const miles = thermometerDistanceMiles(walk.start, walk.finish);
    return Number.isFinite(miles) ? miles : null;
}

/** Share of the target walked, or null until both a target and finish exist. */
export function walkProgressFraction(walk: ActiveWalk): number | null {
    const target = walkTargetMiles(walk);
    const progress = walkProgressMiles(walk);
    if (target === null || progress === null) return null;
    return progress / target;
}

/** Reaching the target is only a cue; it never confirms or answers the walk. */
export function walkReachedTarget(walk: ActiveWalk): boolean {
    const target = walkTargetMiles(walk);
    const progress = walkProgressMiles(walk);
    return target !== null && progress !== null && progress >= target;
}

/**
 * Apply a live fix only while the finish is still GPS-driven. Manual
 * corrections and confirmed finishes are deliberately immune.
 */
export function walkWithLocation(walk: ActiveWalk, point: CluePoint): ActiveWalk {
    if (walk.finishSource !== "live" || walk.finishConfirmed) return walk;
    if (samePoint(walk.finish, point)) return walk;
    return { ...walk, finish: { ...point } };
}
