import { guidedTrail, type GuidedTrail } from "./steps.ts";

export type GuidedTrailInput<Id extends string> = {
    stepIds: readonly Id[];
    labels: readonly string[];
    step: Id;
    /** The panel's prompt for its own setup steps. */
    prompt: (step: Id) => string;
};

export type GuidedTrailView<Id extends string> = GuidedTrail<Id> & {
    prompt: string;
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
    return {
        ...trail,
        prompt: prompt(step),
    };
}
