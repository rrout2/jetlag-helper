import { GuidedStep } from "../GuidedStep";
import { describeGuidedTrail } from "./trailHeader.ts";

export type GuidedTrailHeaderProps<Id extends string> = {
    stepIds: readonly Id[];
    labels: readonly string[];
    step: Id;
    /** The panel's prompt for its own setup steps. */
    prompt: (step: Id) => string;
    onStep: (step: Id) => void;
    /** Tiny phones keep the trail and prompt in one row. */
    inline?: boolean;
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
    inline = false,
}: GuidedTrailHeaderProps<Id>) {
    const trail = describeGuidedTrail({ stepIds, labels, step, prompt });
    return (
        <GuidedStep
            inline={inline}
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
