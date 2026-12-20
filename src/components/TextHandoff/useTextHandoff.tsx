import {
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";

import {
    HANDOFF_COPIED,
    HANDOFF_COPY_FAILED,
    HANDOFF_UNAVAILABLE,
    createBrowserHandoffAdapters,
    createTextHandoffController,
    type HandoffFallbackReason,
    type TextHandoffTransport,
} from "../../utils/textHandoff";
import panelStyles from "../SeekerPanel/panel.module.css";
import styles from "./TextHandoff.module.css";

export type TextHandoffProps = {
    /**
     * Identity of the selected question or confirmed answer. Any change clears
     * Copied, errors and the selectable fallback, and cancels in-flight work.
     * Null disables sharing until there is something shareable.
     */
    shareKey: string | null;
    /** Primary action label, e.g. "Share question", "Share again" or "Share answer". */
    shareLabel: string;
    /** Secondary action label. Defaults to "Copy message". */
    copyLabel?: string;
    /**
     * Persist/finalize the message before any link is exposed. Resolve to the
     * complete readable message and link. Rejecting keeps the link hidden and
     * shows the error instead. Called once per shareKey until it changes.
     */
    prepare: () => Promise<string> | string;
    /** Disable both actions until the question inputs are finalized or answer confirmed. */
    disabled?: boolean;
    /** Replaces a thrown preparation error's user-facing text. */
    prepareErrorMessage?: string;
    /** Optional platform boundary override; defaults to Web Share and Clipboard APIs. */
    transport?: Partial<TextHandoffTransport>;
    /** Prefix for data-testid attributes. Defaults to "text-handoff". */
    testId?: string;
    className?: string;
};

/**
 * Shared text handoff controls for Seeker question sharing and Hider answer
 * sharing. The controller is the only place the prepared message is held; no
 * question, answer, location or game data enters this component.
 */
// The Seeker moves controls from Preview to Awaiting answer during prepare.
// Keep the controller in the owner so changing sheets cannot cancel that share.
export function useTextHandoff(
    props: TextHandoffProps | null,
    options?: {
        /** Notifies the owner when the selectable fallback appears or clears. */
        onFallbackChange?: (fallback: HandoffFallbackReason | null) => void;
    }
) {
    const {
        shareKey,
        shareLabel,
        copyLabel = "Copy message",
        prepare,
        disabled = false,
        prepareErrorMessage,
        transport,
        testId = "text-handoff",
        className,
    } = props ?? { shareKey: null, shareLabel: "", prepare: () => "" };
    const latest = useRef({
        prepare,
        prepareErrorMessage,
        transport,
        onFallbackChange: options?.onFallbackChange,
    });
    latest.current = {
        prepare,
        prepareErrorMessage,
        transport,
        onFallbackChange: options?.onFallbackChange,
    };

    const [controller] = useState(() => {
        const browser = createBrowserHandoffAdapters();
        return createTextHandoffController(
            {
                prepare: async () => {
                    const override = latest.current.prepareErrorMessage;
                    try {
                        const message = await latest.current.prepare();
                        if (
                            override !== undefined &&
                            override.trim() !== "" &&
                            (typeof message !== "string" || message.trim() === "")
                        ) {
                            throw new Error(override);
                        }
                        return message;
                    } catch (error) {
                        if (override !== undefined && override.trim() !== "") {
                            throw new Error(override);
                        }
                        throw error;
                    }
                },
                canHandoff: (message) =>
                    (latest.current.transport?.canHandoff ?? browser.canHandoff)(message),
                openHandoff: (message) =>
                    (latest.current.transport?.openHandoff ?? browser.openHandoff)(message),
                copyText: (message) =>
                    (latest.current.transport?.copyText ?? browser.copyText)(message),
            },
            shareKey
        );
    });

    const state = useSyncExternalStore(
        controller.subscribe,
        controller.getState,
        controller.getState
    );

    const shareButtonRef = useRef<HTMLButtonElement>(null);
    const messageRef = useRef<HTMLPreElement>(null);
    const lastSubjectKey = useRef(shareKey);
    const lastFocusToken = useRef(state.focusMessage);

    useLayoutEffect(() => {
        if (lastSubjectKey.current === shareKey) return;
        lastSubjectKey.current = shareKey;
        const active = typeof document === "undefined" ? null : document.activeElement;
        const fallbackFocused = Boolean(
            messageRef.current &&
                active !== null &&
                (active === messageRef.current || messageRef.current.contains(active))
        );
        controller.setSubjectKey(shareKey);
        if (fallbackFocused) shareButtonRef.current?.focus();
    }, [controller, shareKey]);

    useEffect(() => () => controller.cancelPending(), [controller]);

    useLayoutEffect(() => {
        if (lastFocusToken.current === state.focusMessage) return;
        lastFocusToken.current = state.focusMessage;
        messageRef.current?.focus({ preventScroll: true });
    }, [state.focusMessage]);

    useLayoutEffect(() => {
        latest.current.onFallbackChange?.(state.fallback);
    }, [state.fallback]);

    if (!props) return null;
    const busy = state.phase !== "idle";
    const actionsDisabled = disabled || shareKey === null || busy;
    const showFallback = state.fallback !== null && state.message !== null;
    const rootClassName = className ? `${styles.handoff} ${className}` : styles.handoff;

    return (
        <div
            className={rootClassName}
            data-testid={testId}
            data-phase={state.phase}
            data-fallback={state.fallback ?? undefined}
            aria-busy={busy}
        >
            <div className={styles.actions}>
                <button
                    ref={shareButtonRef}
                    type="button"
                    className={`${panelStyles.button} ${styles.primary}`}
                    disabled={actionsDisabled}
                    onClick={() => void controller.share()}
                    data-testid={`${testId}-share`}
                >
                    {shareLabel}
                </button>
                <button
                    type="button"
                    className={`${panelStyles.text} ${styles.secondary}`}
                    disabled={actionsDisabled}
                    onClick={() => void controller.copy()}
                    data-testid={`${testId}-copy`}
                >
                    {copyLabel}
                </button>
            </div>
            <span
                className={styles.status}
                role="status"
                aria-live="polite"
                data-testid={`${testId}-status`}
            >
                {state.copied ? HANDOFF_COPIED : ""}
            </span>
            {state.error && (
                <p
                    className={panelStyles.error}
                    role="alert"
                    data-testid={`${testId}-error`}
                >
                    {state.error}
                </p>
            )}
            {showFallback && (
                <div
                    className={styles.fallback}
                    data-testid={`${testId}-fallback`}
                    data-reason={state.fallback}
                >
                    <p className={styles.explanation}>
                        {state.fallback === "unavailable"
                            ? HANDOFF_UNAVAILABLE
                            : HANDOFF_COPY_FAILED}
                    </p>
                    <pre
                        ref={messageRef}
                        tabIndex={0}
                        className={styles.message}
                        aria-label="Message to copy manually"
                        data-testid={`${testId}-message`}
                    >
                        {state.message}
                    </pre>
                </div>
            )}
        </div>
    );
}
