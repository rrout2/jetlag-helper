import { useEffect, useState } from "react";
import { useNarrowViewport } from "../../utils/pointPlacement";
import {
    pendingAnswerLabels,
    pendingQuestionDetail,
    pendingQuestionTitle,
    type PendingQuestion,
} from "../../utils/pendingQuestions";
import type { OutcomePreview, QuestionAnswer } from "../../utils/questionOutcome";
import { GuidedStep } from "../GuidedStep";
import ReviewIcon from "./ReviewIcon";
import ReviewImpact from "./ReviewImpact";
import panelStyles from "./panel.module.css";
import styles from "./Review.module.css";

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
        <section className={panelStyles.pendingSection} data-testid="pending-list">
            <span className={panelStyles.label}>
                Awaiting answer · {pending.length}
            </span>
            <ul className={panelStyles.list}>
                {pending.map((question) => {
                    const title = pendingQuestionTitle(question.question);
                    return (
                        <li
                            key={question.id}
                            className={activeId === question.id
                                ? `${panelStyles.row} ${panelStyles.pendingRow} ${panelStyles.pendingActive}`
                                : `${panelStyles.row} ${panelStyles.pendingRow}`}
                            data-testid="pending-row"
                            data-pending-id={question.id}
                            data-pending-kind={question.question.kind}
                        >
                            <div className={panelStyles.rowTop}>
                                <span className={panelStyles.kind}>{question.question.kind}</span>
                                <span className={panelStyles.name} data-testid="pending-label">
                                    {title}
                                </span>
                                <span className={panelStyles.pendingWhen} data-testid="pending-asked-at">
                                    {askedAtText(question.askedAt)}
                                </span>
                            </div>
                            <div className={panelStyles.rowMeta}>
                                <span data-testid="pending-detail">
                                    {pendingQuestionDetail(question.question)}
                                </span>
                            </div>
                            <div className={panelStyles.tools}>
                                <button
                                    type="button"
                                    className={panelStyles.button}
                                    onClick={() => onOpen(question.id)}
                                    data-testid="pending-open"
                                >
                                    Answer
                                </button>
                                <button
                                    type="button"
                                    className={panelStyles.text}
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

const STEPS = ["Answer", "Map effect"];
const PROMPTS = ["Choose the Hider’s answer", "Check the map effect"];

export type PendingQuestionPanelProps = {
    handoff?: React.ReactNode;
    /** The selectable share fallback is currently shown inside the handoff. */
    shareFallback?: boolean;
    pending: PendingQuestion;
    onAnswer: (answer: QuestionAnswer) => void;
    onDiscard: () => void;
    onClose: () => void;
    onStartCorrection?: () => void;
    /** Shown after a replacement so the Seeker tells the Hider which link to use. */
    replacementNotice?: string | null;
    /** The answer being previewed on the map before anything is recorded. */
    previewAnswer?: QuestionAnswer | null;
    /** Actual map effect of the selected answer against the current game. */
    previewOutcome?: OutcomePreview | null;
    onPreviewAnswerChange?: (answer: QuestionAnswer | null) => void;
};

/**
 * Detail for one pending question. Its frozen configuration is shown before
 * a concise answer choice and the real map effect; recording stays explicit.
 */
export default function PendingQuestionPanel({
    handoff,
    shareFallback = false,
    pending,
    onAnswer,
    onDiscard,
    onClose,
    onStartCorrection,
    replacementNotice,
    previewAnswer = null,
    previewOutcome = null,
    onPreviewAnswerChange,
}: PendingQuestionPanelProps) {
    const narrow = useNarrowViewport();
    const title = pendingQuestionTitle(pending.question);
    const answers = pendingAnswerLabels(pending.question);
    const [step, setStep] = useState<"question" | "answer" | "impact">("question");
    const fallbackStep = shareFallback && step === "question";

    useEffect(() => {
        setStep("question");
    }, [pending.id]);

    function chooseAnswer(answer: QuestionAnswer) {
        onPreviewAnswerChange?.(answer);
        setStep("impact");
    }

    function changeStep(index: number) {
        if (index <= 0) {
            setStep("answer");
            return;
        }
        if (previewAnswer !== null) setStep("impact");
    }

    return (
        <div
            className={styles.flow}
            data-testid="pending-panel"
            data-pending-kind={pending.question.kind}
            data-preview-answer={previewAnswer ?? undefined}
        >
            {replacementNotice && !fallbackStep && (
                <p
                    className={panelStyles.conflict}
                    role="status"
                    data-testid="pending-replacement-notice"
                >
                    {replacementNotice}
                </p>
            )}
            {step !== "question" && (
                <GuidedStep steps={STEPS} current={step === "answer" ? 0 : 1} onStep={changeStep}
                    prompt={PROMPTS[step === "answer" ? 0 : 1]} />
            )}
            {step !== "impact" && !fallbackStep && <div className={styles.card}>
                {!narrow && <strong className={styles.cardTitle}>{title}</strong>}
                <span className={styles.cardLine} data-testid="pending-panel-detail">
                    {pendingQuestionDetail(pending.question)}
                </span>
            </div>}
            {step === "question" && !fallbackStep && <p className={styles.hint} data-testid="pending-panel-hint">
                Asked {askedAtText(pending.askedAt)}
            </p>}
            {step === "answer" && (
                <div
                    className={styles.answerGrid}
                    role="group"
                    aria-label="Record the hider's answer"
                >
                    {(["keep", "exclude"] as const).map((answer) => (
                        <button
                            key={answer}
                            type="button"
                            className={styles.answerChoice}
                            aria-pressed={previewAnswer === answer}
                            onClick={() => chooseAnswer(answer)}
                            data-testid={`pending-answer-${answer}`}
                        >
                            <ReviewIcon name={answer === "keep" ? "check" : "cross"} />
                            <span className={styles.answerChoiceStack}>
                                <strong className={styles.answerChoiceStrong}>
                                    {answers[answer]}
                                </strong>
                            </span>
                        </button>
                    ))}
                </div>
            )}
            {step === "impact" && previewAnswer !== null && (
                <>
                    <div className={styles.card}>
                        <span className={styles.cardLabel}>{title}</span>
                        <strong className={styles.answerText}>
                            {answers[previewAnswer]}
                        </strong>
                    </div>
                    <ReviewImpact
                        outcome={previewOutcome}
                        testIdPrefix="pending-panel"
                    />
                    <div className={styles.actions}>
                        <button
                            type="button"
                            className={styles.primary}
                            disabled={previewOutcome === null}
                            onClick={() => onAnswer(previewAnswer)}
                            data-testid="pending-record-answer"
                        >
                            <ReviewIcon name="record" />
                            <span>Record answer</span>
                        </button>
                    </div>
                </>
            )}
            {step === "question" && (
                <>
                    {handoff}
                    <button type="button" className={styles.textButton} data-testid="pending-enter-answer"
                        onClick={() => setStep("answer")}>
                        <ReviewIcon name="record" /> Enter answer
                    </button>
                </>
            )}
            {step === "answer" && (
                <button type="button" className={styles.textButton} onClick={() => {
                    onPreviewAnswerChange?.(null);
                    setStep("question");
                }}>
                    <ReviewIcon name="back" /> Back to question
                </button>
            )}
            {step === "question" && <div className={styles.footer}>
                {onStartCorrection && (
                    <button
                        type="button"
                        className={styles.textButton}
                        onClick={onStartCorrection}
                        aria-label="Correct question"
                        data-testid="pending-correct"
                    >
                        <ReviewIcon name="edit" />
                        <span>Correct</span>
                    </button>
                )}
                <button
                    type="button"
                    className={styles.textButton}
                    onClick={onDiscard}
                    aria-label="Discard question"
                    data-testid="pending-panel-discard"
                >
                    <ReviewIcon name="trash" />
                    <span>Discard</span>
                </button>
                {!narrow && (
                    <button
                        type="button"
                        className={styles.textButton}
                        onClick={onClose}
                        aria-label="Back to map"
                        data-testid="pending-panel-close"
                    >
                        <ReviewIcon name="back" />
                        <span>Map</span>
                    </button>
                )}
            </div>}
        </div>
    );
}
