import PanelIcon from "../PanelIcon";
import type { DraftSummary } from "../../utils/questionDraftPlan";
import type { QuestionKind } from "../../utils/questionLabels";
import styles from "./panel.module.css";
import ask from "./AskPanel.module.css";

export type { DraftSummary, QuestionKind };

const OPTIONS: ReadonlyArray<{ kind: QuestionKind; title: string; detail: string }> = [
    {
        kind: "radar",
        title: "Radar",
        detail: "Inside or outside?",
    },
    {
        kind: "matching",
        title: "Matching",
        detail: "Same landmark or district?",
    },
    {
        kind: "thermometer",
        title: "Thermometer",
        detail: "Hotter or colder?",
    },
];

export type AskPanelProps = {
    onPick: (kind: QuestionKind) => void;
    draft: DraftSummary | null;
    replacingKind: QuestionKind | null;
    onResumeDraft: () => void;
    onDiscardDraft: () => void;
    onDiscardAndStart: () => void;
};

export default function AskPanel({
    onPick,
    draft,
    replacingKind,
    onResumeDraft,
    onDiscardDraft,
    onDiscardAndStart,
}: AskPanelProps) {
    return (
        <div className={ask.panel} data-testid="ask-panel">
            {draft && !replacingKind && (
                <div className={styles.draft} data-testid="draft-banner">
                    <div>
                        <span className={styles.label}>Saved draft</span>
                        <strong>{draft.label}</strong>
                        <span className={styles.draftDetail}>{draft.detail}</span>
                    </div>
                    <div className={styles.draftActions}>
                        <button
                            type="button"
                            onClick={onResumeDraft}
                            data-testid="draft-resume"
                        >
                            Resume question
                        </button>
                        <button
                            type="button"
                            className={styles.text}
                            onClick={onDiscardDraft}
                            data-testid="draft-discard"
                        >
                            Discard draft
                        </button>
                    </div>
                </div>
            )}
            {draft && replacingKind && (
                <div className={styles.draftReplace} role="alert" data-testid="draft-replace">
                    <p>
                        Replace your {draft.label} draft?
                    </p>
                    <div className={styles.draftActions}>
                        <button
                            type="button"
                            onClick={onResumeDraft}
                            data-testid="draft-resume"
                        >
                            Resume question
                        </button>
                        <button
                            type="button"
                            onClick={onDiscardAndStart}
                            data-testid="draft-discard-and-start"
                        >
                            Start over
                        </button>
                    </div>
                </div>
            )}
            {!replacingKind && (
                <div className={`${styles.choices} ${ask.choices}`}>
                    {OPTIONS.map(({ kind, title, detail }, index) => (
                        <button
                            key={kind}
                            type="button"
                            className={ask.choice}
                            onClick={() => onPick(kind)}
                            data-testid={`ask-${kind}`}
                        >
                            <span className={ask.index} aria-hidden="true">
                                {String(index + 1).padStart(2, "0")}
                            </span>
                            <span className={ask.icon}>
                                <PanelIcon name={kind} />
                            </span>
                            <span className={ask.text}>
                                <strong className={ask.title}>{title}</strong>
                                <span className={ask.detail}>{detail}</span>
                            </span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
