import { formatRemainingPercent } from "../RemainingAreaBadge/RemainingAreaBadge";
import type { AnswerRecord } from "../../utils/questionOutcome";
import styles from "./AnswerSummary.module.css";

const ANSWER_TEXT: Record<AnswerRecord["answer"], string> = {
    keep: "Yes",
    exclude: "No",
};

function questionLabel(record: AnswerRecord): string {
    switch (record.question.kind) {
        case "radar":
            return record.question.label?.trim() || "Radar";
        case "matching":
            return record.question.label?.trim() || "Matching";
        case "thermometer":
            return record.question.label?.trim() || "Thermometer";
    }
}

function answerLabel(record: AnswerRecord): string {
    if (record.question.kind === "radar") {
        return `${ANSWER_TEXT[record.answer]}, ${record.answer === "keep" ? "inside" : "outside"}`;
    }
    if (record.question.kind === "thermometer") {
        return record.answer === "keep" ? "Hotter" : "Colder";
    }
    return `${ANSWER_TEXT[record.answer]}, ${record.answer === "keep" ? "same" : "different"}`;
}

export type AnswerSummaryProps = {
    record: AnswerRecord;
    onUndo: () => void;
    /** Opens the clue log on the answer that emptied the area. */
    onReview?: () => void;
};

/**
 * Brief result after recording an answer. It reports the fraction of the
 * preceding possible area that the answer removed, the share of the city that
 * remains, and offers Undo or a way into the clue log for a conflict without
 * opening history first.
 */
export default function AnswerSummary({ record, onUndo, onReview }: AnswerSummaryProps) {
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
            </div>
        </div>
    );
}
