import type { ReactNode } from "react";
import type { QuestionKind } from "../../utils/questionLabels";
import type { QuestionAnswer, QuestionPreview } from "../../utils/questionOutcome";
import guided from "./GuidedQuestion.module.css";
import PreviewCards from "./PreviewCards";

export type PreviewSectionProps = {
    kind: QuestionKind;
    question: string;
    preview: QuestionPreview | null;
    /** The answer currently projected on the map, or null before selection. */
    answer: QuestionAnswer | null;
    onAnswerChange: (answer: QuestionAnswer | null) => void;
    /** Editing, correction or other follow-up controls for the preview step. */
    children?: ReactNode;
};

/**
 * Preview surface used while editing a clue or correcting an awaiting
 * question: the question, the same outcome cards and inline impact, and the
 * panel's explicit save/replace controls. Normal new questions use the
 * combined finalization surface instead of a second action screen.
 */
export default function PreviewSection({
    kind,
    question,
    preview,
    answer,
    onAnswerChange,
    children,
}: PreviewSectionProps) {
    return (
        <div className={guided.previewSection}>
            <p className={guided.questionText}>{question}</p>
            <PreviewCards
                kind={kind}
                preview={preview}
                answer={answer}
                onSelect={onAnswerChange}
                prompt="Tap an outcome to preview its map effect."
            />
            {children}
        </div>
    );
}
