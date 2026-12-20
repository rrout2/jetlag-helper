import type { OutcomePreview } from "./questionOutcome.ts";
import { formatPercent } from "./percent.ts";

export type AnswerImpactDescription = {
    conflict: boolean;
    impact: string;
    remaining: string;
};

/**
 * Wording shared by the pre-record map-effect preview on inbound answer links
 * and manually answered awaiting questions. It mirrors the post-record summary
 * so the map effect the Seeker previews matches the one that gets recorded.
 */
export function describeAnswerImpact(
    outcome: OutcomePreview | null
): AnswerImpactDescription {
    if (!outcome) {
        return {
            conflict: false,
            impact: "Preview unavailable",
            remaining: "The map isn’t ready yet.",
        };
    }
    if (outcome.conflict) {
        return {
            conflict: true,
            impact: "No possible area remains",
            remaining: "Recording would leave no possible area.",
        };
    }
    const impact = outcome.fractionOfCurrent === null
        ? "Impact unavailable"
        : `${formatPercent(Math.max(0, 1 - outcome.fractionOfCurrent))} of the possible area eliminated`;
    const remaining = outcome.fractionOfCity === null
        ? "Remaining area unknown"
        : `${formatPercent(outcome.fractionOfCity)} of the city remains`;
    return { conflict: false, impact, remaining };
}
