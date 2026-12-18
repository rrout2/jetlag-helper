import type { AnswerReviewResolution } from "../../utils/answerReview";
import type { Clue } from "../../utils/clues";
import { replyLabel } from "../../utils/questionLabels";
import { describeQuestion } from "../../utils/shareMessages";
import styles from "./panel.module.css";

export type AnswerReviewPanelProps = {
    resolution: AnswerReviewResolution;
    onRecord: () => void;
    onDismiss: () => void;
    onEditClue?: (clue: Clue) => void;
    recordError?: string | null;
};

/**
 * Explicit review of an inbound answer link. Opening the link never records a
 * clue: the map only changes after **Record answer** is chosen and rechecked.
 */
export default function AnswerReviewPanel({
    resolution,
    onRecord,
    onDismiss,
    onEditClue,
    recordError,
}: AnswerReviewPanelProps) {
    if (resolution.status === "ready") {
        const description = describeQuestion(resolution.finalized.question);
        return (
            <div
                data-testid="answer-review-panel"
                data-review-status="ready"
                data-question-kind={resolution.finalized.question.kind}
            >
                <p className={styles.direction}>
                    Review the Hider’s answer. Nothing is recorded until you choose
                    Record answer.
                </p>
                <div className={styles.center} data-testid="answer-review-question">
                    <span>Finalized question</span>
                    <strong>{description.title}</strong>
                    {description.lines.map((line) => (
                        <span key={line} className={styles.coords}>
                            {line}
                        </span>
                    ))}
                </div>
                <div className={styles.center} data-testid="answer-review-answer">
                    <span>Proposed answer</span>
                    <strong>
                        {replyLabel(description.kind, resolution.answer)}
                    </strong>
                </div>
                {recordError && (
                    <p
                        className={styles.error}
                        role="alert"
                        data-testid="answer-review-record-error"
                    >
                        {recordError}
                    </p>
                )}
                <div className={styles.answers}>
                    <button
                        type="button"
                        onClick={onRecord}
                        data-testid="answer-review-record"
                    >
                        <span aria-hidden="true">Record</span>
                        <strong>Record answer</strong>
                    </button>
                </div>
                <div className={styles.footer}>
                    <button
                        type="button"
                        className={styles.text}
                        onClick={onDismiss}
                        data-testid="answer-review-dismiss"
                    >
                        Dismiss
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
                        className={styles.button}
                        onClick={() => onEditClue?.(resolution.clue)}
                        data-testid="answer-review-edit-clue"
                    >
                        Edit recorded clue
                    </button>
                </div>
            )}
            <div className={styles.footer}>
                <button
                    type="button"
                    className={styles.text}
                    onClick={onDismiss}
                    data-testid="answer-review-dismiss"
                >
                    Back to map
                </button>
            </div>
        </div>
    );
}
