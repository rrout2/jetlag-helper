import type { ReactNode } from "react";
import type { QuestionAnswer, QuestionPreview } from "../../utils/questionOutcome";
import { formatRemainingPercent } from "../RemainingAreaBadge/RemainingAreaBadge";
import ActionIcon from "./ActionIcon";
import type { FinishStepId } from "./steps";
import styles from "../SeekerPanel/panel.module.css";
import guided from "./GuidedQuestion.module.css";

export type FinishOption = readonly [label: string, testId: string];
export type FinishOptions = Record<QuestionAnswer, FinishOption>;

type SaveLater = {
    testId: string;
    disabled: boolean;
    onClick: () => void;
};

type Props = {
    step: FinishStepId;
    onStep: (step: FinishStepId) => void;
    handoff?: ReactNode;
    question: string;
    answer: QuestionAnswer;
    options: FinishOptions;
    preview: QuestionPreview | null;
    disabled: boolean;
    onAnswerChange: (answer: QuestionAnswer) => void;
    onRecord: (answer: QuestionAnswer) => void;
    saveLater?: SaveLater | null;
};

function impactText(preview: QuestionPreview | null, answer: QuestionAnswer): string {
    const outcome = preview?.[answer];
    if (!outcome) return "—";
    return outcome.fractionOfCurrent === null
        ? "—"
        : `${formatRemainingPercent(outcome.fractionOfCurrent)} remains`;
}

/**
 * Shared finish steps for every question: a compact action choice, a focused
 * share/copy screen, or manual answer selection with impact confirmation.
 */
export default function FinalizeFlow({
    step,
    onStep,
    handoff,
    question,
    answer,
    options,
    preview,
    disabled,
    onAnswerChange,
    onRecord,
    saveLater,
}: Props) {
    if (step === "actions") {
        return (
            <div className={guided.finishScreen} data-testid="guided-actions">
                <div className={guided.finishChoices}>
                    <button
                        type="button"
                        className={`${styles.button} ${guided.action} ${guided.primary}`}
                        disabled={disabled}
                        onClick={() => onStep("share")}
                        data-testid="guided-open-share"
                    >
                        <ActionIcon name="next" />
                        Share question
                    </button>
                    <button
                        type="button"
                        className={`${styles.button} ${guided.action}`}
                        disabled={disabled}
                        onClick={() => onStep("manual")}
                        data-testid="record-manually"
                    >
                        <ActionIcon name="answer" />
                        Record answer myself
                    </button>
                    {saveLater && (
                        <button
                            type="button"
                            className={`${styles.button} ${guided.action}`}
                            disabled={saveLater.disabled}
                            onClick={saveLater.onClick}
                            data-testid={saveLater.testId}
                        >
                            <ActionIcon name="clock" />
                            Save for later
                        </button>
                    )}
                </div>
            </div>
        );
    }

    if (step === "share") {
        return (
            <div className={guided.finishScreen} data-testid="guided-share">
                <p className={guided.questionText}>{question}</p>
                {handoff}
            </div>
        );
    }

    if (step === "manual") {
        return (
            <div className={guided.finishScreen} data-testid="guided-manual">
                <p className={guided.questionText}>{question}</p>
                <div
                    className={guided.answerChoices}
                    role="group"
                    aria-label="Choose the answer"
                >
                    {(["keep", "exclude"] as const).map((choice) => (
                        <button
                            key={choice}
                            type="button"
                            className={`${styles.button} ${guided.action} ${guided.answerChoice}`}
                            aria-pressed={answer === choice}
                            disabled={disabled}
                            onClick={() => {
                                onAnswerChange(choice);
                                onStep("confirm");
                            }}
                            data-testid={`guided-manual-${choice}`}
                        >
                            {options[choice][0]}
                        </button>
                    ))}
                </div>
            </div>
        );
    }

    const [label, testId] = options[answer];
    return (
        <div className={guided.finishScreen} data-testid="guided-confirm">
            <p className={guided.questionText}>{question}</p>
            <div className={guided.summary} data-testid="guided-confirm-impact">
                <div className={guided.summaryRow}>
                    <span>Answer</span>
                    <strong className={guided.summaryValue} data-testid="guided-confirm-answer">
                        {label}
                    </strong>
                </div>
                <div className={guided.summaryRow}>
                    <span>Map effect</span>
                    <strong className={guided.summaryValue}>
                        {impactText(preview, answer)}
                    </strong>
                </div>
            </div>
            <div className={guided.actionRow}>
                <button
                    type="button"
                    className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                    disabled={disabled}
                    onClick={() => onRecord(answer)}
                    data-testid={testId}
                >
                    <ActionIcon name="check" />
                    Record answer · {label}
                </button>
            </div>
        </div>
    );
}
