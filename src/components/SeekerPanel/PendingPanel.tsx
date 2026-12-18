import {
    pendingAnswerLabels,
    pendingQuestionDetail,
    pendingQuestionTitle,
    type PendingQuestion,
} from "../../utils/pendingQuestions";
import type { QuestionAnswer } from "../../utils/questionOutcome";
import styles from "./panel.module.css";

function twoDigits(value: number): string {
    return String(value).padStart(2, "0");
}

/** Absolute local timestamp, matching the clue log's style. */
function askedAtText(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "Unknown time";
    return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())} ` +
        `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

export type PendingListProps = {
    pending: readonly PendingQuestion[];
    activeId: string | null;
    onOpen: (id: string) => void;
    onDiscard: (id: string) => void;
};

/**
 * Questions waiting for the hider. They sit above answered clues so the next
 * action is always visible, and each row opens without touching the draft.
 */
export function PendingList({ pending, activeId, onOpen, onDiscard }: PendingListProps) {
    if (pending.length === 0) return null;

    return (
        <section className={styles.pendingSection} data-testid="pending-list">
            <span className={styles.label}>
                Awaiting answer · {pending.length}
            </span>
            <ul className={styles.list}>
                {pending.map((question) => {
                    const title = pendingQuestionTitle(question.question);
                    return (
                        <li
                            key={question.id}
                            className={activeId === question.id
                                ? `${styles.row} ${styles.pendingRow} ${styles.pendingActive}`
                                : `${styles.row} ${styles.pendingRow}`}
                            data-testid="pending-row"
                            data-pending-id={question.id}
                            data-pending-kind={question.question.kind}
                        >
                            <div className={styles.rowTop}>
                                <span className={styles.kind}>{question.question.kind}</span>
                                <span className={styles.name} data-testid="pending-label">
                                    {title}
                                </span>
                                <span className={styles.pendingWhen} data-testid="pending-asked-at">
                                    {askedAtText(question.askedAt)}
                                </span>
                            </div>
                            <div className={styles.rowMeta}>
                                <span data-testid="pending-detail">
                                    {pendingQuestionDetail(question.question)}
                                </span>
                            </div>
                            <div className={styles.tools}>
                                <button
                                    type="button"
                                    className={styles.button}
                                    onClick={() => onOpen(question.id)}
                                    data-testid="pending-open"
                                >
                                    Answer
                                </button>
                                <button
                                    type="button"
                                    className={styles.text}
                                    onClick={() => onDiscard(question.id)}
                                    data-testid="pending-discard"
                                >
                                    Discard
                                </button>
                            </div>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

export type PendingQuestionPanelProps = {
    pending: PendingQuestion;
    onAnswer: (answer: QuestionAnswer) => void;
    onDiscard: () => void;
    onClose: () => void;
    onStartCorrection?: () => void;
    /** Shown after a replacement so the Seeker tells the Hider which link to use. */
    replacementNotice?: string | null;
};

/**
 * Detail for one pending question. Its frozen configuration is shown before
 * the answer controls so movement or a reload cannot change what was asked.
 */
export default function PendingQuestionPanel({
    pending,
    onAnswer,
    onDiscard,
    onClose,
    onStartCorrection,
    replacementNotice,
}: PendingQuestionPanelProps) {
    const title = pendingQuestionTitle(pending.question);
    const answers = pendingAnswerLabels(pending.question);

    return (
        <div data-testid="pending-panel" data-pending-kind={pending.question.kind}>
            {replacementNotice && (
                <p
                    className={styles.conflict}
                    role="status"
                    data-testid="pending-replacement-notice"
                >
                    {replacementNotice}
                </p>
            )}
            <div className={styles.center}>
                <span>Question</span>
                <strong>{title}</strong>
                <span className={styles.coords} data-testid="pending-panel-detail">
                    {pendingQuestionDetail(pending.question)}
                </span>
            </div>
            <p className={styles.hint} data-testid="pending-panel-hint">
                Asked {askedAtText(pending.askedAt)}. Answer against the area that
                is possible now.
            </p>
            <div className={styles.answers} role="group" aria-label="Record the hider's answer">
                {(["keep", "exclude"] as const).map((answer) => (
                    <button
                        key={answer}
                        type="button"
                        onClick={() => onAnswer(answer)}
                        data-testid={`pending-answer-${answer}`}
                    >
                        <span>Answer</span>
                        <strong>{answers[answer]}</strong>
                    </button>
                ))}
            </div>
            <div className={styles.actions}>
                {onStartCorrection && (
                    <button
                        type="button"
                        className={styles.button}
                        onClick={onStartCorrection}
                        data-testid="pending-correct"
                    >
                        Correct question
                    </button>
                )}
            </div>
            <div className={styles.footer}>
                <button
                    type="button"
                    className={styles.text}
                    onClick={onDiscard}
                    data-testid="pending-panel-discard"
                >
                    Discard question
                </button>
                <button
                    type="button"
                    className={styles.text}
                    onClick={onClose}
                    data-testid="pending-panel-close"
                >
                    Back to map
                </button>
            </div>
        </div>
    );
}
