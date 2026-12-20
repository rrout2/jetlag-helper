/**
 * Step definitions and transitions for the compact guided question sheets.
 * Keeping the flow rules here lets the three panels share one vocabulary and
 * makes step skipping and auto-advance decisions directly testable.
 */

export type RadarStepId = "origin" | "radius" | "preview";
export type MatchingStepId = "category" | "selection" | "preview";
export type ThermometerStepId = "distance" | "start" | "finish" | "preview";

export const FINISH_STEP_IDS = ["actions", "share", "manual", "confirm"] as const;
export type FinishStepId = (typeof FINISH_STEP_IDS)[number];

export const RADAR_STEP_IDS = ["radius", "origin", "preview"] as const satisfies
    readonly RadarStepId[];
export const MATCHING_STEP_IDS = ["category", "selection", "preview"] as const satisfies
    readonly MatchingStepId[];
export const THERMOMETER_STEP_IDS = [
    "distance",
    "start",
    "finish",
    "preview",
] as const satisfies readonly ThermometerStepId[];

export function guidedStepIndex<Id extends string>(
    ids: readonly Id[],
    id: Id
): number {
    const index = ids.indexOf(id);
    return index < 0 ? 0 : index;
}

export function isFinishStep(id: string): id is FinishStepId {
    return (FINISH_STEP_IDS as readonly string[]).includes(id);
}

export function finishStepLabel(step: FinishStepId): string {
    if (step === "actions") return "Action";
    if (step === "share") return "Share";
    if (step === "manual") return "Answer";
    return "Confirm";
}

export function finishStepPrompt(step: FinishStepId): string {
    if (step === "actions") return "Choose an action";
    if (step === "share") return "Share question";
    if (step === "manual") return "Choose the answer";
    return "Confirm the answer";
}

export function finishStepTrail(step: FinishStepId): FinishStepId[] {
    if (step === "actions") return ["actions"];
    if (step === "share") return ["actions", "share"];
    if (step === "manual") return ["actions", "manual"];
    return ["actions", "manual", "confirm"];
}

export type GuidedTrail<Id extends string> = {
    steps: string[];
    current: number;
    stepAt: (index: number) => Id | FinishStepId | undefined;
};

/**
 * Progress labels and index mapping for the base steps plus the chosen finish
 * branch. Shared so all three question panels keep editable progress and back.
 */
export function guidedTrail<Id extends string>(
    baseIds: readonly Id[],
    baseLabels: readonly string[],
    step: Id | FinishStepId
): GuidedTrail<Id> {
    const finish = isFinishStep(step);
    const trail = finish ? finishStepTrail(step as FinishStepId) : [];
    const steps = [...baseLabels, ...trail.map(finishStepLabel)];
    const current = finish
        ? baseIds.length + trail.indexOf(step as FinishStepId)
        : guidedStepIndex(baseIds, step as Id);
    return {
        steps,
        current,
        stepAt: (index) => index < baseIds.length
            ? baseIds[index]
            : trail[index - baseIds.length],
    };
}

export function radarStepLabels(): string[] {
    return ["Radius", "Origin", "Preview"];
}

export function matchingStepLabels(isDistrict: boolean): string[] {
    return ["Category", isDistrict ? "District" : "Landmark", "Preview"];
}

export function thermometerStepLabels(): string[] {
    return ["Distance", "Start", "Finish", "Preview"];
}

export function radarPrompt(step: RadarStepId): string {
    if (step === "origin") return "Confirm the center";
    if (step === "radius") return "Choose a radius";
    return "Preview question";
}

export function matchingPrompt(
    step: MatchingStepId,
    isDistrict: boolean
): string {
    if (step === "category") return "Choose a category";
    if (step === "selection") {
        return isDistrict ? "Choose the district" : "Choose the landmark";
    }
    return "Preview question";
}

export function thermometerPrompt(
    step: ThermometerStepId,
    liveWalk: boolean
): string {
    if (step === "distance") return "How far will you walk?";
    if (step === "start") return "Choose the start";
    if (step === "finish") {
        return liveWalk ? "Confirm the finish" : "Place the finish";
    }
    return "Preview question";
}

export function initialMatchingStep(): MatchingStepId {
    return "category";
}

export type RadarStartState = {
    editing: boolean;
};

/**
 * Editing a recorded Radar clue starts on its saved center so the seeker can
 * confirm or re-pin it. New questions and pending corrections start at radius.
 */
export function initialRadarStep({ editing }: RadarStartState): RadarStepId {
    return editing ? "origin" : "radius";
}

export type ThermometerStartState = {
    liveWalk: boolean;
    walkConfirmed: boolean;
};

/** An active walk fixes the start, so it opens on the finish or preview. */
export function initialThermometerStep({
    liveWalk,
    walkConfirmed,
}: ThermometerStartState): ThermometerStepId {
    if (!liveWalk) return "distance";
    return walkConfirmed ? "preview" : "finish";
}

export function nextRadarStepAfterOrigin(): RadarStepId {
    return "preview";
}

export function nextRadarStepAfterRadius(): RadarStepId {
    return "origin";
}

export function nextMatchingStepAfterCategory(): MatchingStepId {
    return "selection";
}

export function nextMatchingStepAfterSelection(): MatchingStepId {
    return "preview";
}

export type ThermometerDistanceAdvance = {
    liveWalk: boolean;
    walkConfirmed: boolean;
    editing: boolean;
    hasStart: boolean;
    hasFinish: boolean;
};

/**
 * Discrete distance choices advance past steps that are already settled.
 * An edited thermometer keeps its existing endpoints and returns to preview,
 * while a fresh question still asks for the start.
 */
export function nextThermometerStepAfterDistance({
    liveWalk,
    walkConfirmed,
    editing,
    hasStart,
    hasFinish,
}: ThermometerDistanceAdvance): ThermometerStepId {
    if (liveWalk) return walkConfirmed ? "preview" : "finish";
    if (editing && hasStart && hasFinish) return "preview";
    return "start";
}

export function nextThermometerStepAfterStart(): ThermometerStepId {
    return "finish";
}

export function nextThermometerStepAfterFinish(): ThermometerStepId {
    return "preview";
}

export type MatchingSelectionTransition = {
    step: MatchingStepId;
    wasPlacing: boolean;
    isPlacing: boolean;
    crosshairMode: boolean;
    anchorChanged: boolean;
    categoryChanged: boolean;
    selectionChanged: boolean;
    hasSelection: boolean;
};

/**
 * Landmark/district map taps are discrete choices and advance to preview.
 * Moving the search point with placement waits for its explicit confirmation,
 * except a phone crosshair confirmation, which is already explicit.
 */
export function matchingSelectionAutoAdvances({
    step,
    wasPlacing,
    isPlacing,
    crosshairMode,
    anchorChanged,
    categoryChanged,
    selectionChanged,
    hasSelection,
}: MatchingSelectionTransition): boolean {
    if (step !== "selection" || categoryChanged || isPlacing || !hasSelection) {
        return false;
    }
    if (wasPlacing) return crosshairMode && anchorChanged;
    return !anchorChanged && selectionChanged;
}

export type ThermometerPlacementTransition = {
    endpoint: "start" | "finish" | null;
    step: ThermometerStepId;
    crosshairMode: boolean;
    endpointChanged: boolean;
    liveWalk: boolean;
};

/**
 * A phone crosshair confirmation is the explicit map confirmation, so it can
 * advance. Desktop map clicks wait for the panel's Confirm location button.
 */
export function thermometerPlacementAutoAdvances({
    endpoint,
    step,
    crosshairMode,
    endpointChanged,
    liveWalk,
}: ThermometerPlacementTransition): ThermometerStepId | null {
    if (!crosshairMode || endpoint === null || !endpointChanged) return null;
    if (endpoint === "start" && step === "start") return "finish";
    if (endpoint === "finish" && step === "finish" && !liveWalk) return "preview";
    return null;
}
