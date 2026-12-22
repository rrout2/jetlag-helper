import { useId, useState, type ReactNode } from "react";
import type { QuestionKind } from "../../utils/questionLabels";
import type { QuestionAnswer, QuestionPreview } from "../../utils/questionOutcome";
import guided from "./GuidedQuestion.module.css";
import PreviewCards from "./PreviewCards";

export type FinalizeFlowProps = {
    kind: QuestionKind;
    question: string;
    preview: QuestionPreview | null;
    /** The answer currently projected on the map, or null before selection. */
    answer: QuestionAnswer | null;
    disabled: boolean;
    handoff?: ReactNode;
    onAnswerChange: (answer: QuestionAnswer | null) => void;
    onRecord: (answer: QuestionAnswer) => void;
    /** Test id for the explicit record action of the chosen answer. */
    recordTestId: (answer: QuestionAnswer) => string;
};

/**
 * Variant B finalization: preview cards with map projection, an inline impact
 * and record action for the selected outcome, and a separate Share disclosure.
 * Selecting an outcome closes Share; opening Share clears the preview detail.
 * No intermediate action, manual answer or confirmation screens are needed.
 */
export default function FinalizeFlow({
    kind,
    question,
    preview,
    answer,
    disabled,
    handoff,
    onAnswerChange,
    onRecord,
    recordTestId,
}: FinalizeFlowProps) {
    const [shareOpen, setShareOpen] = useState(false);
    const shareBodyId = useId();

    function changeAnswer(next: QuestionAnswer | null) {
        setShareOpen(false);
        onAnswerChange(next);
    }

    function toggleShare() {
        const next = !shareOpen;
        setShareOpen(next);
        if (next) onAnswerChange(null);
    }

    return (
        <div className={guided.finalizeFlow} data-testid={`guided-finalize-${kind}`}>
            <p className={guided.questionText}>{question}</p>
            <PreviewCards
                kind={kind}
                preview={preview}
                answer={answer}
                onSelect={(choice) => changeAnswer(answer === choice ? null : choice)}
                onClear={() => changeAnswer(null)}
                record={{
                    testId: recordTestId,
                    disabled,
                    onRecord,
                }}
                prompt="Tap an outcome to expand its map effect, then record what the Hider said."
            />
            <div className={guided.previewShare}>
                <button
                    type="button"
                    className={guided.previewShareToggle}
                    aria-expanded={shareOpen}
                    aria-controls={shareBodyId}
                    disabled={disabled || !handoff}
                    onClick={toggleShare}
                    data-testid="guided-share-toggle"
                >
                    <span className={guided.previewShareSummary}>
                        <span className={guided.eyebrow}>Share question</span>
                        <span className={guided.previewShareMeta}>
                            Message + question link
                        </span>
                    </span>
                    <span className={guided.detailsToggle} aria-hidden="true" />
                </button>
                <div
                    id={shareBodyId}
                    className={guided.previewShareBody}
                    hidden={!shareOpen}
                    data-testid="guided-share"
                >
                    {shareOpen ? handoff : null}
                </div>
            </div>
        </div>
    );
}
