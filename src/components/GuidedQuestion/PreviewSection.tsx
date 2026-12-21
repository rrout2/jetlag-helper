import type { ReactNode } from "react";
import type { QuestionKind } from "../../utils/questionLabels";
import type { QuestionAnswer, QuestionPreview } from "../../utils/questionOutcome";
import panel from "../SeekerPanel/panel.module.css";
import guided from "./GuidedQuestion.module.css";
import { describePreviewOutcomes } from "./previewOutcomes.ts";

export type PreviewSectionProps = {
    kind: QuestionKind;
    question: string;
    preview: QuestionPreview | null;
    answer: QuestionAnswer;
    onAnswerChange: (answer: QuestionAnswer) => void;
    /** Panel-specific save, replace or continue controls for the preview step. */
    children?: ReactNode;
};

/**
 * Shared preview screen for a guided question: the question text, both answer
 * outcomes with their remaining-area share, and the preview hint. Each panel
 * keeps its own question wording and follow-up controls.
 */
export default function PreviewSection({
    kind,
    question,
    preview,
    answer,
    onAnswerChange,
    children,
}: PreviewSectionProps) {
    const outcomes = preview
        ? describePreviewOutcomes({ kind, preview, answer })
        : null;
    // Radar outcome styling is keyed off its data-testid; other kinds use the card class.
    const outcomesClassName = kind === "radar"
        ? panel.outcomes
        : `${panel.outcomes} ${guided.outcomesCard}`;
    return (
        <div className={guided.previewSection}>
            <p className={guided.questionText}>{question}</p>
            {outcomes && (
                <div
                    className={outcomesClassName}
                    role="group"
                    aria-label="Preview each answer without recording it"
                    data-testid={outcomes.groupTestId}
                >
                    <span className={panel.label}>Preview · share of current area</span>
                    <div className={panel.outcomeButtons}>
                        {outcomes.options.map((option) => (
                            <button
                                key={option.answer}
                                type="button"
                                className={panel.outcomeButton}
                                aria-pressed={option.pressed}
                                onClick={() => onAnswerChange(option.answer)}
                                data-testid={option.testId}
                            >
                                <span>{option.label}</span>
                                <strong>{option.share}</strong>
                            </button>
                        ))}
                    </div>
                    <p className={panel.hint} data-testid={outcomes.noteTestId}>
                        Tap an outcome to preview it.
                    </p>
                </div>
            )}
            {children}
        </div>
    );
}
