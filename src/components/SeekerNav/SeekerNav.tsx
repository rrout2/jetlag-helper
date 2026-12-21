import styles from "./SeekerNav.module.css";
import PanelIcon from "../PanelIcon";

export type SeekerNavView = "clues" | "ask" | "layers";

export type SeekerNavProps = {
    clueCount: number;
    /** Questions waiting for the hider, reachable without opening Ask. */
    pendingCount: number;
    /** True while Ask or one of its question panels is open. */
    activeView: string | null;
    hintVisible: boolean;
    onDismissHint: () => void;
    onOpen: (view: SeekerNavView, opener: HTMLButtonElement) => void;
    className?: string;
};

export default function SeekerNav({
    clueCount,
    pendingCount,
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
                    onClick={(event) => onOpen("clues", event.currentTarget)}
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
                    onClick={(event) => onOpen("clues", event.currentTarget)}
                    data-testid="nav-clues"
                >
                    Clues <span className={styles.count}>{clueCount}</span>
                </button>
                <button
                    type="button"
                    aria-pressed={activeView === "layers"}
                    onClick={(event) => onOpen("layers", event.currentTarget)}
                    data-testid="nav-layers"
                >
                    Layers
                </button>
            </div>
        </nav>
    );
}
