import { useRef, useState, type PointerEvent, type ReactNode, type Ref } from "react";
import styles from "./SeekerPanel.module.css";

export type SeekerPanelProps = {
    panelRef?: Ref<HTMLElement>;
    /** Identifies the open surface. Existing journeys read this as data-panel-view. */
    view: string;
    kicker: string;
    title: string;
    onBack?: () => void;
    onClose: () => void;
    children: ReactNode;
};

const DRAG_THRESHOLD = 48;

/**
 * Floating side panel on desktop, draggable bottom sheet on phones.
 * Collapsing only hides the body; the map and navigation stay usable.
 */
export default function SeekerPanel({
    panelRef,
    view,
    kicker,
    title,
    onBack,
    onClose,
    children,
}: SeekerPanelProps) {
    const [collapsed, setCollapsed] = useState(false);
    const dragStart = useRef<number | null>(null);

    function startDrag(event: PointerEvent<HTMLDivElement>) {
        dragStart.current = event.clientY;
        event.currentTarget.setPointerCapture(event.pointerId);
    }

    function drag(event: PointerEvent<HTMLDivElement>) {
        if (dragStart.current === null) return;
        const distance = event.clientY - dragStart.current;
        if (distance > DRAG_THRESHOLD && !collapsed) setCollapsed(true);
        if (distance < -DRAG_THRESHOLD && collapsed) setCollapsed(false);
    }

    function endDrag(event: PointerEvent<HTMLDivElement>) {
        dragStart.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
    }

    return (
        <section
            ref={panelRef}
            className={`${styles.sheet}${collapsed ? ` ${styles.collapsed}` : ""}`}
            data-testid="clue-panel-body"
            data-panel-view={view}
            data-collapsed={collapsed ? "true" : "false"}
        >
            <div
                className={styles.handle}
                role="presentation"
                aria-hidden
                data-testid="seeker-panel-handle"
                onPointerDown={startDrag}
                onPointerMove={drag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
            />
            <header className={styles.head}>
                <div className={styles.titles}>
                    {onBack && (
                        <button
                            type="button"
                            className={styles.back}
                            aria-label="Back to Ask"
                            onClick={onBack}
                            data-testid="seeker-panel-back"
                        >
                            ‹
                        </button>
                    )}
                    <div className={styles.heading}>
                        <span className={styles.kicker}>{kicker}</span>
                        <strong>{title}</strong>
                    </div>
                </div>
                <div className={styles.headActions}>
                    <button
                        type="button"
                        className={styles.iconButton}
                        aria-label={collapsed ? "Reopen panel" : "Collapse panel"}
                        aria-expanded={!collapsed}
                        onClick={() => setCollapsed((current) => !current)}
                        data-testid={collapsed ? "seeker-panel-reopen" : "seeker-panel-collapse"}
                    >
                        {collapsed ? "▴" : "▾"}
                    </button>
                    <button
                        type="button"
                        className={styles.close}
                        aria-label="Close clue panel"
                        onClick={onClose}
                        data-testid="clue-panel-close"
                    >
                        ×
                    </button>
                </div>
            </header>
            {!collapsed && <div className={styles.body}>{children}</div>}
        </section>
    );
}
