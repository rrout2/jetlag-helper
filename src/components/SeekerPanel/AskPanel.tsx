import styles from "./panel.module.css";

export type QuestionKind = "radar" | "matching" | "thermometer";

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

export default function AskPanel({ onPick }: { onPick: (kind: QuestionKind) => void }) {
    return (
        <div data-testid="ask-panel">
            <p className={styles.direction}>
                Pick a question type. Configure it here, then answer from the map.
            </p>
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
