import {
    finishStepPrompt,
    guidedTrail,
    isFinishStep,
    type FinishStepId,
} from "./steps.ts";

export type GuidedTrailInput<Id extends string> = {
    stepIds: readonly Id[];
    labels: readonly string[];
    step: Id | FinishStepId;
    /** The panel's prompt for its own setup steps. */
    prompt: (step: Id) => string;
};

export type GuidedTrailView<Id extends string> = {
    /** Finish branches have no fixed step count. */
    branching: boolean;
    steps: string[];
    current: number;
    prompt: string;
    stepAt: (index: number) => Id | FinishStepId | undefined;
};

/**
 * Resolve the shared progress trail and prompt for a guided question sheet.
 * Panels keep owning their current step and choose the next one themselves.
 */
export function describeGuidedTrail<Id extends string>({
    stepIds,
    labels,
    step,
    prompt,
}: GuidedTrailInput<Id>): GuidedTrailView<Id> {
    const trail = guidedTrail(stepIds, labels, step);
    let branching: boolean;
    let heading: string;
    if (isFinishStep(step)) {
        branching = true;
        heading = finishStepPrompt(step);
    } else {
        branching = false;
        heading = prompt(step as Id);
    }
    return {
        branching,
        steps: trail.steps,
        current: trail.current,
        prompt: heading,
        stepAt: trail.stepAt,
    };
}
