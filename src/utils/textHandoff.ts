/**
 * Shared text handoff and clipboard boundary.
 *
 * The controller never receives a question, answer, location or game object.
 * It only ever handles the explicit readable message returned by `prepare`,
 * and passes that exact string to the platform handoff or clipboard. This is
 * the privacy boundary for both the Seeker's question message and the Hider's
 * answer message.
 */

export const HANDOFF_COPIED = "Copied";
export const HANDOFF_COPY_FAILED =
    "Couldn’t copy automatically. Select the full message below to copy it manually.";
export const HANDOFF_UNAVAILABLE =
    "This device can’t open a messaging app. Copy the message below, or select it and copy it manually.";
export const HANDOFF_PREPARE_FAILED = "Couldn’t prepare the message. Try again.";

export type HandoffFallbackReason = "unavailable" | "copy-failed";
export type HandoffPhase = "idle" | "preparing" | "sharing" | "copying";

export type TextHandoffState = {
    phase: HandoffPhase;
    /** Full readable message and link; null until preparation succeeds for the current subject. */
    message: string | null;
    /** True only after automatic copying succeeds for the current subject. */
    copied: boolean;
    /** Set when the selectable fallback should be shown. */
    fallback: HandoffFallbackReason | null;
    /** Preparation failure shown instead of exposing a link. */
    error: string | null;
    /** Increments whenever the selectable message should receive keyboard focus. */
    focusMessage: number;
};

export type TextHandoffDeps = {
    /**
     * Persist or finalize the shareable message before any link is exposed.
     * Must resolve to the complete readable message (including its link).
     */
    prepare: () => Promise<string> | string;
    /** Whether the platform can open its messaging handoff for this message. */
    canHandoff: (message: string) => boolean;
    /** Open the platform messaging handoff. Reject with AbortError on cancellation. */
    openHandoff: (message: string) => Promise<void>;
    /** Write the full message to the clipboard. */
    copyText: (message: string) => Promise<void>;
};

export type TextHandoffController = {
    getState(): TextHandoffState;
    subscribe(listener: () => void): () => void;
    /** Changing the subject resets all status and ignores in-flight results. */
    setSubjectKey(key: string | null): void;
    share(): Promise<void>;
    copy(): Promise<void>;
    /** Ignore any in-flight preparation or platform result (used on unmount). */
    cancelPending(): void;
};

const INITIAL_STATE: TextHandoffState = {
    phase: "idle",
    message: null,
    copied: false,
    fallback: null,
    error: null,
    focusMessage: 0,
};

function isAbortError(error: unknown): boolean {
    if (typeof error !== "object" || error === null) return false;
    const candidate = error as { name?: unknown; code?: unknown };
    return candidate.name === "AbortError" || candidate.code === 20;
}

function prepareErrorText(error: unknown): string {
    if (error instanceof Error && error.message.trim() !== "") return error.message;
    return HANDOFF_PREPARE_FAILED;
}

export function createTextHandoffController(
    deps: TextHandoffDeps,
    initialSubjectKey: string | null = null
): TextHandoffController {
    let subjectKey = initialSubjectKey;
    let generation = 0;
    let state: TextHandoffState = INITIAL_STATE;
    const listeners = new Set<() => void>();

    function update(patch: Partial<TextHandoffState>): void {
        state = { ...state, ...patch };
        for (const listener of listeners) listener();
    }

    function isCurrent(operation: number): boolean {
        return generation === operation;
    }

    function revealFallback(reason: HandoffFallbackReason): void {
        update({
            phase: "idle",
            copied: false,
            fallback: reason,
            focusMessage: state.focusMessage + 1,
        });
    }

    async function ensureMessage(operation: number): Promise<string | null> {
        if (state.message !== null) return state.message;

        let message: unknown;
        try {
            message = await Promise.resolve().then(() => deps.prepare());
        } catch (error) {
            if (!isCurrent(operation)) return null;
            update({ phase: "idle", error: prepareErrorText(error) });
            return null;
        }
        if (!isCurrent(operation)) return null;
        if (typeof message !== "string" || message.trim() === "") {
            update({ phase: "idle", error: HANDOFF_PREPARE_FAILED });
            return null;
        }
        update({ message });
        return message;
    }

    async function share(): Promise<void> {
        if (subjectKey === null || state.phase !== "idle") return;
        const operation = ++generation;
        update({ phase: "preparing", copied: false, error: null });

        const message = await ensureMessage(operation);
        if (message === null || !isCurrent(operation)) return;

        let available = false;
        try {
            available = deps.canHandoff(message);
        } catch (error) {
            // Deliberate recovery: a platform capability check that throws is
            // treated as unavailable. Message text is private, so never log it.
            void error;
            available = false;
        }
        if (!isCurrent(operation)) return;
        if (!available) {
            revealFallback("unavailable");
            return;
        }

        update({ phase: "sharing", message });
        try {
            await deps.openHandoff(message);
            if (!isCurrent(operation)) return;
            update({ phase: "idle" });
        } catch (error) {
            if (!isCurrent(operation)) return;
            if (isAbortError(error)) {
                // Returning from the handoff or cancelling it makes no claim.
                update({ phase: "idle" });
                return;
            }
            revealFallback("unavailable");
        }
    }

    async function copy(): Promise<void> {
        if (subjectKey === null || state.phase !== "idle") return;
        const operation = ++generation;
        update({ phase: "preparing", copied: false, error: null });

        const message = await ensureMessage(operation);
        if (message === null || !isCurrent(operation)) return;

        update({ phase: "copying", message });
        try {
            await deps.copyText(message);
            if (!isCurrent(operation)) return;
            update({ phase: "idle", copied: true, fallback: null });
        } catch (error) {
            // Clipboard denial is an expected fallback, not a noisy error.
            // Never log the message or link, which may contain private data.
            void error;
            if (!isCurrent(operation)) return;
            revealFallback("copy-failed");
        }
    }

    return {
        getState: () => state,
        subscribe: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        setSubjectKey: (key) => {
            if (key === subjectKey) return;
            subjectKey = key;
            generation++;
            state = { ...INITIAL_STATE, focusMessage: state.focusMessage };
            for (const listener of listeners) listener();
        },
        share,
        copy,
        cancelPending: () => {
            generation++;
        },
    };
}

export type HandoffPlatform = {
    share?: (data: { text: string }) => Promise<void>;
    canShare?: (data: { text: string }) => boolean;
    clipboard?: { writeText: (text: string) => Promise<void> };
};

export type TextHandoffTransport = {
    canHandoff: (message: string) => boolean;
    openHandoff: (message: string) => Promise<void>;
    copyText: (message: string) => Promise<void>;
};

export function readBrowserPlatform(): HandoffPlatform {
    if (typeof navigator === "undefined") return {};
    const navigatorWithShare = navigator as Navigator & {
        share?: (data: { text: string }) => Promise<void>;
        canShare?: (data: { text: string }) => boolean;
    };
    const share =
        typeof navigatorWithShare.share === "function"
            ? navigatorWithShare.share.bind(navigatorWithShare)
            : undefined;
    const canShare =
        typeof navigatorWithShare.canShare === "function"
            ? navigatorWithShare.canShare.bind(navigatorWithShare)
            : undefined;
    const clipboard =
        navigatorWithShare.clipboard &&
        typeof navigatorWithShare.clipboard.writeText === "function"
            ? {
                  writeText: navigatorWithShare.clipboard.writeText.bind(
                      navigatorWithShare.clipboard
                  ),
              }
            : undefined;
    return { share, canShare, clipboard };
}

function unsupportedError(message: string): Error {
    const error = new Error(message);
    error.name = "NotSupportedError";
    return error;
}

export function createBrowserHandoffAdapters(
    fixedPlatform?: HandoffPlatform
): TextHandoffTransport {
    // Resolve the live browser APIs on each call so a browser can inject or
    // replace them after mount, while tests can supply a controlled platform.
    const platform = () => fixedPlatform ?? readBrowserPlatform();

    return {
        canHandoff: (message) => {
            const target = platform();
            if (!target.share) return false;
            if (!target.canShare) return true;
            try {
                return target.canShare({ text: message }) === true;
            } catch (error) {
                // Deliberate recovery: an unsupported or throwing canShare
                // check disables handoff. Never log the message text.
                void error;
                return false;
            }
        },
        openHandoff: async (message) => {
            const target = platform();
            if (!target.share) {
                throw unsupportedError("Messaging handoff is unavailable on this device.");
            }
            await target.share({ text: message });
        },
        copyText: async (message) => {
            const target = platform();
            if (!target.clipboard) {
                throw unsupportedError("The clipboard is unavailable on this device.");
            }
            await target.clipboard.writeText(message);
        },
    };
}
