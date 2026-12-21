import { useRef, useState, type PointerEvent, type ReactNode, type Ref } from "react";
import { useNarrowViewport } from "../../utils/pointPlacement";
import styles from "./SeekerPanel.module.css";
import PanelIcon from "../PanelIcon";

export type PanelPlacement = {
    direction: string;
    confirmLabel: string;
    confirmTestId: string;
    cancelTestId: string;
    onConfirm: () => void;
    onCancel: () => void;
};

export type SeekerPanelProps = {
    panelRef?: Ref<HTMLElement>;
    /** Identifies the open surface. Existing journeys read this as data-panel-view. */
    view: string;
    kicker: string;
    title: string;
    onBack?: () => void;
    onClose: () => void;
    /** Accessible name for the panel close control. */
    closeLabel?: string;
    /** On phones the sheet collapses to just these placement controls. */
    placement?: PanelPlacement | null;
    /** Hider panels sit above the phone safe area without the Seeker nav gap. */
    variant?: "seeker" | "hider";
    /** Mark the Seeker's question/answer surfaces for compact phone layout. */
    asking?: boolean;
    floatingClose?: boolean;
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
    closeLabel = "Close clue panel",
    placement = null,
    variant = "seeker",
    asking = false,
    floatingClose = false,
    children,
}: SeekerPanelProps) {
    const [collapsed, setCollapsed] = useState(false);
    const narrow = useNarrowViewport();
    // On phones the question arrow collapses to the map header and one tap
    // reopens the exact step; desktop keeps the Back to Ask arrow.
    const arrowCollapses = narrow && Boolean(onBack);
    const dragStart = useRef<number | null>(null);

    function startDrag(event: PointerEvent<HTMLDivElement>) {
        if (placement) return;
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
            id={variant === "seeker" ? "seeker-panel" : undefined}
            className={styles.sheet}
            aria-label={title}
            data-testid="clue-panel-body"
            data-panel-view={view}
            data-variant={variant}
            data-asking={asking ? "true" : "false"}
            data-floating-close={floatingClose ? "true" : undefined}
            data-collapsed={collapsed && !placement ? "true" : "false"}
            data-placing={placement ? "true" : undefined}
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
                    {onBack && arrowCollapses && (
                        <button
                            type="button"
                            aria-label={collapsed ? "Reopen panel" : "Collapse panel"}
                            aria-expanded={!collapsed}
                            onClick={() => {
                                if (!placement) setCollapsed((current) => !current);
                            }}
                            data-testid={collapsed
                                ? "seeker-panel-reopen"
                                : "seeker-panel-collapse"}
                        >
                            <PanelIcon name={collapsed ? "expand" : "collapse"} />
                        </button>
                    )}
                    {onBack && !arrowCollapses && (
                        <button
                            type="button"
                            aria-label="Back to Ask"
                            onClick={onBack}
                            data-testid="seeker-panel-back"
                        >
                            <PanelIcon name="back" />
                        </button>
                    )}
                    <div className={styles.heading}>
                        <span className={styles.kicker}>{kicker}</span>
                        <strong>{title}</strong>
                    </div>
                </div>
                <div className={styles.headActions}>
                    {!placement && !arrowCollapses && (
                        <button
                            type="button"
                            aria-label={collapsed ? "Reopen panel" : "Collapse panel"}
                            aria-expanded={!collapsed}
                            onClick={() => setCollapsed((current) => !current)}
                            data-testid={collapsed ? "seeker-panel-reopen" : "seeker-panel-collapse"}
                        >
                            <PanelIcon name={collapsed ? "expand" : "collapse"} />
                        </button>
                    )}
                    {!floatingClose && <button
                        type="button"
                        aria-label={closeLabel}
                        onClick={onClose}
                        data-testid="clue-panel-close"
                    >
                        <PanelIcon name="close" />
                    </button>}
                </div>
            </header>
            {placement && (
                <div className={styles.body} data-testid="placement-bar">
                    <p className={styles.placementDirection}>{placement.direction}</p>
                    <div className={styles.placementActions}>
                        <button
                            type="button"
                            className={styles.placementConfirm}
                            onClick={placement.onConfirm}
                            data-testid={placement.confirmTestId}
                        >
                            {placement.confirmLabel}
                        </button>
                        <button
                            type="button"
                            className={styles.placementCancel}
                            onClick={placement.onCancel}
                            data-testid={placement.cancelTestId}
                        >
                            Cancel pick
                        </button>
                    </div>
                </div>
            )}
            {/* Preserve the current step across map picks and sheet collapse. */}
            <div className={styles.body} hidden={!!placement || collapsed}>
                {children}
            </div>
        </section>
    );
}
