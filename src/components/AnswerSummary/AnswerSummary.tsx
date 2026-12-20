import { formatRemainingPercent } from "../RemainingAreaBadge/RemainingAreaBadge";
import PanelIcon from "../PanelIcon";
import type { AnswerRecord } from "../../utils/questionOutcome";
import { questionTitle, replyLabel } from "../../utils/questionLabels";
import styles from "./AnswerSummary.module.css";

function questionLabel(record: AnswerRecord): string {
    return questionTitle(record.question);
}

function answerLabel(record: AnswerRecord): string {
    return replyLabel(record.question.kind, record.answer);
}

export type AnswerSummaryProps = {
    record: AnswerRecord;
    onUndo: () => void;
    /** Dismisses the result without touching the recorded clue. */
    onDismiss: () => void;
    /** Opens the clue log on the answer that emptied the area. */
    onReview?: () => void;
};

/**
 * Brief result after recording an answer. It reports the fraction of the
 * preceding possible area that the answer removed, the share of the city that
 * remains, and offers Undo or a way into the clue log for a conflict without
 * opening history first.
 */
export default function AnswerSummary({ record, onUndo, onDismiss, onReview }: AnswerSummaryProps) {
    const impact = record.conflict
        ? "No possible area remains"
        : record.eliminatedFraction === null
            ? "Impact unavailable"
            : `${formatRemainingPercent(record.eliminatedFraction)} of the possible area eliminated`;
    const remaining = record.conflict
        ? "Review the clues or undo"
        : record.remainingFraction === null
            ? "Remaining area unknown"
            : `${formatRemainingPercent(record.remainingFraction)} of the city remains`;

    return (
        <div
            className={record.conflict ? `${styles.summary} ${styles.conflict}` : styles.summary}
            role="status"
            aria-live="polite"
            data-testid="answer-summary"
            data-answer={record.answer}
            data-conflict={record.conflict || undefined}
        >
            <div className={styles.text}>
                <span className={styles.kicker}>
                    {questionLabel(record)} · {answerLabel(record)}
                </span>
                <strong data-testid="answer-summary-impact">{impact}</strong>
                <span data-testid="answer-summary-remaining">{remaining}</span>
            </div>
            <div className={styles.actions}>
                {record.conflict && onReview && (
                    <button
                        type="button"
                        className={styles.action}
                        onClick={onReview}
                        data-testid="answer-summary-review"
                    >
                        Review clues
                    </button>
                )}
                <button
                    type="button"
                    className={styles.action}
                    onClick={onUndo}
                    data-testid="answer-summary-undo"
                >
                    Undo
                </button>
                <button
                    type="button"
                    className={styles.dismiss}
                    aria-label="Dismiss answer summary"
                    onClick={onDismiss}
                    data-testid="answer-summary-dismiss"
                >
                    <PanelIcon name="close" />
                </button>
            </div>
        </div>
    );
}
