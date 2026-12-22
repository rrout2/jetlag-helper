import {
    ANSWER_OPTION_LABELS,
    replyLabel,
    type QuestionKind,
} from "../../utils/questionLabels.ts";
import { formatPercent } from "../../utils/percent.ts";
import type {
    QuestionAnswer,
    QuestionPreview,
} from "../../utils/questionOutcome.ts";

export type PreviewOutcomeOption = {
    answer: QuestionAnswer;
    /** Short option word shown on the preview card. */
    label: string;
    /** The Hider's own answer wording for the expanded preview detail. */
    reply: string;
    /** Share of the current possible area that survives this answer. */
    share: string;
    /** Compact percentage shown as the card figure. */
    percent: string;
    /** Meter fill in the range 0..1. */
    meter: number;
    pressed: boolean;
    testId: string;
};

export type PreviewOutcomes = {
    groupTestId: string;
    noteTestId: string;
    options: PreviewOutcomeOption[];
};

export type PreviewOutcomesInput = {
    kind: QuestionKind;
    preview: QuestionPreview;
    answer: QuestionAnswer | null;
};

/**
 * Shared preview card data for a guided question. Question kinds already own
 * their short answer words; deriving labels and test ids here keeps Radar,
 * Matching and Thermometer previews from drifting apart.
 */
export function describePreviewOutcomes({
    kind,
    preview,
    answer,
}: PreviewOutcomesInput): PreviewOutcomes {
    const labels = ANSWER_OPTION_LABELS[kind];
    return {
        groupTestId: `${kind}-outcomes`,
        noteTestId: `${kind}-preview-note`,
        options: (["keep", "exclude"] as const).map((choice) => {
            const outcome = preview[choice];
            const fraction = outcome.fractionOfCurrent;
            const clamped = fraction === null
                ? 0
                : Math.min(1, Math.max(0, fraction));
            const percent = fraction === null ? "—" : formatPercent(clamped);
            return {
                answer: choice,
                label: labels[choice],
                reply: replyLabel(kind, choice),
                share: fraction === null ? "—" : `${percent} remains`,
                percent,
                meter: clamped,
                testId: `${kind}-preview-${choice}`,
                pressed: answer === choice,
            };
        }),
    };
}
