import {
    ANSWER_OPTION_LABELS,
    type QuestionKind,
} from "../../utils/questionLabels.ts";
import { formatPercent } from "../../utils/percent.ts";
import type {
    QuestionAnswer,
    QuestionPreview,
} from "../../utils/questionOutcome.ts";

export type PreviewOutcomeOption = {
    answer: QuestionAnswer;
    label: string;
    share: string;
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
    answer: QuestionAnswer;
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
            return {
                answer: choice,
                label: labels[choice],
                share: outcome.fractionOfCurrent === null
                    ? "—"
                    : `${formatPercent(outcome.fractionOfCurrent)} remains`,
                testId: `${kind}-preview-${choice}`,
                pressed: answer === choice,
            };
        }),
    };
}
