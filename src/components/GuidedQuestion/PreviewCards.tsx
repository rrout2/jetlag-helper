import { useId, useRef } from "react";
import { describeAnswerImpact } from "../../utils/answerImpact";
import type { QuestionKind } from "../../utils/questionLabels";
import type { QuestionAnswer, QuestionPreview } from "../../utils/questionOutcome";
import ReviewIcon from "../SeekerPanel/ReviewIcon";
import styles from "../SeekerPanel/panel.module.css";
import guided from "./GuidedQuestion.module.css";
import { describePreviewOutcomes } from "./previewOutcomes";

export type PreviewRecordAction = {
    /** Test id for the explicit record action of the selected answer. */
    testId: (answer: QuestionAnswer) => string;
    disabled: boolean;
    onRecord: (answer: QuestionAnswer) => void;
};

export type PreviewCardsProps = {
    kind: QuestionKind;
    preview: QuestionPreview | null;
    /** The answer currently projected on the map, or null before selection. */
    answer: QuestionAnswer | null;
    onSelect: (answer: QuestionAnswer) => void;
    /** Clears an expanded preview; omitted when the preview cannot be cleared. */
    onClear?: () => void;
    /** Explicit record action shown inside the expanded preview. */
    record?: PreviewRecordAction | null;
    /** Instructional copy shown before an outcome is selected. */
    prompt?: string;
};

/**
 * Variant B preview cards: two outcome figures lead, and selecting one expands
 * its real map impact in place together with the explicit record action.
 */
export default function PreviewCards({
    kind,
    preview,
    answer,
    onSelect,
    onClear,
    record = null,
    prompt = "Tap an outcome to expand its map effect.",
}: PreviewCardsProps) {
    const expansionId = useId();
    const cardRefs = useRef<Record<QuestionAnswer, HTMLButtonElement | null>>({
        keep: null,
        exclude: null,
    });

    if (!preview) return null;
    const outcomes = describePreviewOutcomes({ kind, preview, answer });
    const outcome = answer === null ? null : preview[answer];
    const selected = outcomes.options.find((option) => option.answer === answer) ?? null;
    const impact = outcome ? describeAnswerImpact(outcome) : null;

    function clearPreview() {
        const previous = answer;
        onClear?.();
        if (previous) cardRefs.current[previous]?.focus();
    }

    return (
        <>
            <div
                className={guided.previewCards}
                role="group"
                aria-label="Preview each answer without recording it"
                data-testid={outcomes.groupTestId}
            >
                {outcomes.options.map((option) => {
                    const pressed = option.pressed;
                    return (
                        <button
                            key={option.answer}
                            ref={(element) => {
                                cardRefs.current[option.answer] = element;
                            }}
                            type="button"
                            className={guided.previewCard}
                            aria-pressed={pressed}
                            aria-expanded={pressed}
                            aria-controls={expansionId}
                            onClick={() => onSelect(option.answer)}
                            data-testid={option.testId}
                        >
                            <span className={guided.previewCardTop}>
                                <span className={guided.previewCardLabel}>{option.label}</span>
                                <span className={guided.previewCardMark} aria-hidden="true">
                                    <ReviewIcon name={pressed ? "check" : "next"} />
                                </span>
                            </span>
                            <strong className={guided.previewCardValue}>{option.percent}</strong>
                            <span className={guided.previewCardSub}>
                                of current area remains
                            </span>
                            <span className={guided.previewMeter} aria-hidden="true">
                                <span
                                    style={{
                                        width: `${Math.round(option.meter * 100)}%`,
                                    }}
                                />
                            </span>
                        </button>
                    );
                })}
            </div>
            <section
                id={expansionId}
                className={guided.previewExpand}
                data-open={selected !== null}
                aria-live="polite"
                data-testid={`${kind}-preview-detail`}
            >
                {selected && impact ? (
                    <>
                        <div className={guided.previewExpandHead}>
                            <div className={guided.previewExpandCopy}>
                                <span className={guided.eyebrow}>
                                    Preview · “{selected.reply}”
                                </span>
                                <p data-testid={`${kind}-preview-impact`}>
                                    <strong>{impact.remaining}{impact.conflict ? "" : "."}</strong> {impact.impact}.
                                </p>
                            </div>
                            {onClear && (
                                <button
                                    type="button"
                                    className={guided.previewClear}
                                    aria-label="Clear preview"
                                    onClick={clearPreview}
                                    data-testid="guided-preview-clear"
                                >
                                    <ReviewIcon name="cross" />
                                </button>
                            )}
                        </div>
                        {record && (
                            <button
                                type="button"
                                className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                                disabled={record.disabled}
                                onClick={() => record.onRecord(selected.answer)}
                                data-testid={record.testId(selected.answer)}
                            >
                                <ReviewIcon name="record" />
                                <span>Record as Hider’s answer</span>
                            </button>
                        )}
                    </>
                ) : (
                    <p className={guided.previewPrompt} data-testid={outcomes.noteTestId}>
                        {prompt}
                    </p>
                )}
            </section>
        </>
    );
}
