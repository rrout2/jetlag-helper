import { useEffect, useState } from "react";
import type { AnswerReviewResolution } from "../../utils/answerReview";
import type { Clue } from "../../utils/clues";
import type { OutcomePreview } from "../../utils/questionOutcome";
import { replyLabel } from "../../utils/questionLabels";
import { describeQuestion } from "../../utils/shareMessages";
import { GuidedStep } from "../GuidedStep";
import ReviewImpact from "./ReviewImpact";
import ReviewIcon from "./ReviewIcon";
import styles from "./Review.module.css";

const STEPS = ["Question", "Answer", "Map effect"];
const PROMPTS = ["Check the question", "Check the answer", "Check the map effect"];
const LAST_STEP = STEPS.length - 1;

export type AnswerReviewPanelProps = {
    resolution: AnswerReviewResolution;
    onRecord: () => void;
    onDismiss: () => void;
    onEditClue?: (clue: Clue) => void;
    recordError?: string | null;
    /** Actual map effect of the proposed answer against the current game. */
    previewOutcome?: OutcomePreview | null;
};

/**
 * Explicit review of an inbound answer link. Opening the link previews the
 * real map effect without recording a clue: the map only changes after
 * **Record answer** is chosen and rechecked.
 */
export default function AnswerReviewPanel({
    resolution,
    onRecord,
    onDismiss,
    onEditClue,
    recordError,
    previewOutcome = null,
}: AnswerReviewPanelProps) {
    const reviewKey = resolution.status === "ready"
        ? `${resolution.link.reference}:${resolution.answer}:${resolution.pending.id}`
        : resolution.status;
    const [step, setStep] = useState(LAST_STEP);

    useEffect(() => {
        setStep(LAST_STEP);
    }, [reviewKey]);

    if (resolution.status === "ready") {
        const description = describeQuestion(resolution.finalized.question);
        const question = (
            <div className={styles.card} data-testid="answer-review-question">
                <strong className={styles.cardTitle}>{description.title}</strong>
                {description.lines.map((line) => (
                    <span key={line} className={styles.cardLine}>
                        {line}
                    </span>
                ))}
            </div>
        );
        const answer = (
            <div className={styles.card} data-testid="answer-review-answer">
                <span className={styles.cardLabel}>{description.title}</span>
                <strong className={styles.answerText}>
                    {replyLabel(description.kind, resolution.answer)}
                </strong>
            </div>
        );

        return (
            <div
                className={styles.flow}
                data-testid="answer-review-panel"
                data-review-status="ready"
                data-question-kind={resolution.finalized.question.kind}
                data-preview-answer={resolution.answer}
            >
                <GuidedStep
                    steps={STEPS}
                    current={step}
                    onStep={setStep}
                    prompt={PROMPTS[step]}
                />
                {step === 0 && question}
                {step === 1 && (
                    <>
                        {question}
                        {answer}
                    </>
                )}
                {step === LAST_STEP && (
                    <>
                        {answer}
                        <details className={styles.details}>
                            <summary>Question details</summary>
                            {question}
                        </details>
                        <ReviewImpact
                            outcome={previewOutcome}
                            testIdPrefix="answer-review"
                        />
                        {recordError && (
                            <p
                                className={styles.error}
                                role="alert"
                                data-testid="answer-review-record-error"
                            >
                                {recordError}
                            </p>
                        )}
                        <div className={styles.actions}>
                            <button
                                type="button"
                                className={styles.primary}
                                onClick={onRecord}
                                data-testid="answer-review-record"
                            >
                                <ReviewIcon name="record" />
                                <span>Record answer</span>
                            </button>
                        </div>
                    </>
                )}
                {step < LAST_STEP && (
                    <div className={styles.actions}>
                        <button
                            type="button"
                            className={styles.primary}
                            onClick={() =>
                                setStep((current) => Math.min(current + 1, LAST_STEP))
                            }
                            data-testid="answer-review-next"
                        >
                            <ReviewIcon name="next" />
                            <span>
                                {step === 0 ? "Next: answer" : "Preview map effect"}
                            </span>
                        </button>
                    </div>
                )}
                <div className={styles.footer}>
                    <button
                        type="button"
                        className={styles.textButton}
                        onClick={onDismiss}
                        data-testid="answer-review-dismiss"
                    >
                        <ReviewIcon name="back" />
                        <span>Dismiss</span>
                    </button>
                </div>
            </div>
        );
    }

    const canEditClue =
        resolution.status === "already-recorded" &&
        onEditClue !== undefined;
    return (
        <div
            className={styles.flow}
            data-testid="answer-review-panel"
            data-review-status={resolution.status}
        >
            <p className={styles.error} role="alert" data-testid="answer-review-error">
                {resolution.message}
            </p>
            {canEditClue && resolution.status === "already-recorded" && (
                <div className={styles.actions}>
                    <button
                        type="button"
                        className={styles.secondary}
                        onClick={() => onEditClue?.(resolution.clue)}
                        data-testid="answer-review-edit-clue"
                    >
                        <ReviewIcon name="edit" />
                        <span>Edit recorded clue</span>
                    </button>
                </div>
            )}
            <div className={styles.footer}>
                <button
                    type="button"
                    className={styles.textButton}
                    onClick={onDismiss}
                    data-testid="answer-review-dismiss"
                >
                    <ReviewIcon name="back" />
                    <span>Back to map</span>
                </button>
            </div>
        </div>
    );
}
