import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export const SAVE_DELAY_MS = 1_000;

export type SaveOutcome = boolean | undefined;

export type DelayedSaver<T> = {
    /** Replace the pending value and restart the debounce timer. */
    schedule(value: T): void;
    /**
     * Persist immediately, clear any stale debounce timer, and advance the
     * snapshot used by a later flush. Returns false when the writer fails.
     */
    commit(value: T): boolean;
    /** Write the latest successful/scheduled snapshot now (pagehide flush). */
    flush(): void;
    cancel(): void;
};

export function createDelayedSaver<T>(
    save: (value: T) => SaveOutcome,
    delayMs: number = SAVE_DELAY_MS
): DelayedSaver<T> {
    let latest: T | undefined;
    let hasValue = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    function clearTimer() {
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
    }

    function write(value: T): boolean {
        return save(value) === true;
    }

    return {
        schedule(value) {
            latest = value;
            hasValue = true;
            clearTimer();
            timer = setTimeout(() => {
                timer = null;
                if (hasValue && latest !== undefined) write(latest);
            }, delayMs);
        },
        commit(value) {
            clearTimer();
            if (!write(value)) return false;
            latest = value;
            hasValue = true;
            return true;
        },
        flush() {
            clearTimer();
            if (hasValue && latest !== undefined) write(latest);
        },
        cancel() {
            clearTimer();
        },
    };
}

/**
 * Debounces `save` for `value`, flushes on page hide/close, and returns a
 * `commit(next)` function for actions that must persist synchronously before
 * exposing a link. A commit clears the stale debounce timer and updates the
 * snapshot that pagehide writes, so writing storage directly is not enough.
 */
export type DelayedSaveHandle<T> = {
    /** Persist immediately before exposing state that depends on the save. */
    commit(next: T): boolean;
    /** Write the latest scheduled/committed snapshot without cancelling it. */
    flush(): void;
};

export function useDelayedSave<T>(
    value: T,
    save: (value: T) => SaveOutcome
): DelayedSaveHandle<T> {
    const saveRef = useRef(save);
    saveRef.current = save;
    const [saver] = useState(() =>
        createDelayedSaver<T>((next) => saveRef.current(next))
    );

    useLayoutEffect(() => {
        saver.schedule(value);
    }, [saver, value, save]);

    useEffect(() => {
        const flush = () => saver.flush();
        const onVisibilityChange = () => {
            if (document.visibilityState === "hidden") flush();
        };
        window.addEventListener("pagehide", flush);
        document.addEventListener("visibilitychange", onVisibilityChange);
        return () => {
            window.removeEventListener("pagehide", flush);
            document.removeEventListener("visibilitychange", onVisibilityChange);
            saver.cancel();
        };
    }, [saver]);

    const commit = useCallback((next: T) => saver.commit(next), [saver]);
    const flush = useCallback(() => saver.flush(), [saver]);
    return { commit, flush };
}
