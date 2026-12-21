import { GuidedStep } from "../GuidedStep";
import type { FinishStepId } from "./steps";
import { describeGuidedTrail } from "./trailHeader.ts";

export type GuidedTrailHeaderProps<Id extends string> = {
    stepIds: readonly Id[];
    labels: readonly string[];
    step: Id | FinishStepId;
    /** The panel's prompt for its own setup steps. */
    prompt: (step: Id) => string;
    onStep: (step: Id | FinishStepId) => void;
};

/**
 * Shared progress trail and prompt for the guided question panels. The panel
 * still owns its step state and decides where each trail index goes.
 */
export default function GuidedTrailHeader<Id extends string>({
    stepIds,
    labels,
    step,
    prompt,
    onStep,
}: GuidedTrailHeaderProps<Id>) {
    const trail = describeGuidedTrail({ stepIds, labels, step, prompt });
    return (
        <GuidedStep
            branching={trail.branching}
            steps={trail.steps}
            current={trail.current}
            onStep={(index) => {
                const next = trail.stepAt(index);
                if (next) onStep(next);
            }}
            prompt={trail.prompt}
        />
    );
}
