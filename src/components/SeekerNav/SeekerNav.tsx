import styles from "./SeekerNav.module.css";
import PanelIcon from "../PanelIcon";

export type SeekerNavView = "clues" | "ask" | "layers";

export type SeekerNavProps = {
    clueCount: number;
    /** Questions waiting for the hider, reachable without opening Ask. */
    pendingCount: number;
    /** True while Ask or one of its question panels is open. */
    askActive: boolean;
    activeView: string | null;
    hintVisible: boolean;
    onDismissHint: () => void;
    onOpen: (view: SeekerNavView) => void;
    className?: string;
};

export default function SeekerNav({
    clueCount,
    pendingCount,
    askActive,
    activeView,
    hintVisible,
    onDismissHint,
    onOpen,
    className,
}: SeekerNavProps) {
    const rootClassName = className ? `${styles.nav} ${className}` : styles.nav;
    return (
        <nav className={rootClassName} aria-label="Seeker map">
            {hintVisible && (
                <div className={styles.hint} data-testid="ask-hint">
                    <span>
                        Start here — <strong>Ask</strong> a question about the map.
                    </span>
                    <button
                        type="button"
                        aria-label="Dismiss Ask hint"
                        onClick={onDismissHint}
                        data-testid="ask-hint-dismiss"
                    >
                        <PanelIcon name="close" />
                    </button>
                </div>
            )}
            {pendingCount > 0 && (
                <button
                    type="button"
                    className={styles.pending}
                    onClick={() => onOpen("clues")}
                    data-testid="pending-indicator"
                    data-pending-count={pendingCount}
                >
                    <strong>{pendingCount}</strong>{" "}
                    {pendingCount === 1 ? "question" : "questions"} awaiting answer
                </button>
            )}
            <div className={styles.bar} data-testid="nav-bar">
                <button
                    type="button"
                    aria-pressed={activeView === "clues"}
                    onClick={() => onOpen("clues")}
                    data-testid="nav-clues"
                >
                    Clues <span className={styles.count}>{clueCount}</span>
                </button>
                <button
                    type="button"
                    className={styles.ask}
                    aria-pressed={askActive}
                    onClick={() => onOpen("ask")}
                    data-testid="nav-ask"
                >
                    Ask
                </button>
                <button
                    type="button"
                    aria-pressed={activeView === "layers"}
                    onClick={() => onOpen("layers")}
                    data-testid="nav-layers"
                >
                    Layers
                </button>
            </div>
        </nav>
    );
}
