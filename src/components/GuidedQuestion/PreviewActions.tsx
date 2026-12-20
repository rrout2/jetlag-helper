import { useState, type ReactNode } from "react";
import type { QuestionAnswer } from "../../utils/questionOutcome";
import ActionIcon from "./ActionIcon";
import styles from "../SeekerPanel/panel.module.css";
import guided from "./GuidedQuestion.module.css";

type Props = {
    handoff?: ReactNode;
    answer: QuestionAnswer;
    options: Record<QuestionAnswer, [string, string]>;
    disabled: boolean;
    onRecord: (answer: QuestionAnswer) => void;
    children: ReactNode;
};

export default function PreviewActions({ handoff, answer, options, disabled, onRecord, children }: Props) {
    const [manual, setManual] = useState(false);
    const [label, testId] = options[answer];
    return (
        <div className={guided.previewActions}>
            {manual ? (
                <>
                    <button type="button" className={`${styles.button} ${guided.action} ${guided.primary}`}
                        disabled={disabled} onClick={() => onRecord(answer)} data-testid={testId}>
                        <ActionIcon name="check" /> Record answer · {label}
                    </button>
                    <button type="button" className={styles.text} onClick={() => setManual(false)}>
                        Back to sharing
                    </button>
                </>
            ) : (
                <>
                    {handoff}
                    <button type="button" className={`${styles.button} ${guided.action}`}
                        disabled={disabled} onClick={() => setManual(true)} data-testid="record-manually">
                        <ActionIcon name="answer" /> Record answer myself
                    </button>
                    {children}
                </>
            )}
        </div>
    );
}
