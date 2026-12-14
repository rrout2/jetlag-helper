import type { DraftSummary } from "../../utils/questionDraftPlan";
import type { QuestionKind } from "../../utils/questionLabels";
import styles from "./panel.module.css";

export type { DraftSummary, QuestionKind };

const OPTIONS: ReadonlyArray<{ kind: QuestionKind; title: string; detail: string }> = [
    {
        kind: "radar",
        title: "Radar",
        detail: "A center and a radius. Keep the inside or the outside.",
    },
    {
        kind: "matching",
        title: "Matching",
        detail: "The nearest landmark or district. Same or different.",
    },
    {
        kind: "thermometer",
        title: "Thermometer",
        detail: "Walk a set distance. Hotter or colder than the finish.",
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
        <div data-testid="ask-panel">
            <p className={styles.direction}>
                Pick a question type. Configure it here, then answer from the map.
            </p>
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
                        Starting a new question replaces your saved {draft.label} draft.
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
                            Discard and start new
                        </button>
                    </div>
                </div>
            )}
            <div className={styles.choices}>
                {OPTIONS.map(({ kind, title, detail }) => (
                    <button
                        key={kind}
                        type="button"
                        onClick={() => onPick(kind)}
                        data-testid={`ask-${kind}`}
                    >
                        <strong>{title}</strong>
                        <span>{detail}</span>
                    </button>
                ))}
            </div>
        </div>
    );
}
