/**
 * Background update checks for the service worker.
 *
 * Registering the worker checks once. This monitor also asks the browser to
 * refetch the worker when the player returns to the app. Checks are throttled
 * and never overlap so focus, visibility and resume events cannot storm the
 * network, and a failed check leaves the current game running.
 */
export const PWA_UPDATE_THROTTLE_MS = 30_000;
export const PWA_UPDATE_PERIODIC_CHECK_MS = 60 * 60 * 1000;
/** How long to wait for an accepted worker to activate before offering recovery. */
export const PWA_UPDATE_ACTIVATION_TIMEOUT_MS = 10_000;
/** How long Later hides the same waiting update before a later return reoffers it. */
export const PWA_UPDATE_DEFER_COOLDOWN_MS = 5 * 60 * 1000;

export type PwaUpdateRegistration = {
    update(): Promise<unknown>;
};

export type PwaUpdateMonitorEnvironment = {
    isVisible(): boolean;
    now(): number;
    addVisibilityListener(listener: () => void): () => void;
    addFocusListener(listener: () => void): () => void;
    addPageShowListener(listener: () => void): () => void;
    addOnlineListener(listener: () => void): () => void;
    setInterval(callback: () => void, delayMs: number): unknown;
    clearInterval(id: unknown): void;
    onError?(error: unknown): void;
    throttleMs?: number;
    periodicMs?: number;
};

export type PwaUpdateMonitor = {
    /** Ask the browser to check the worker script; throttled unless forced. */
    check(options?: { force?: boolean }): Promise<void>;
    /** Remove listeners and stop periodic checks. */
    dispose(): void;
};

export function createBrowserUpdateEnvironment(): PwaUpdateMonitorEnvironment {
    return {
        isVisible: () => document.visibilityState === "visible",
        now: () => Date.now(),
        addVisibilityListener(listener) {
            document.addEventListener("visibilitychange", listener);
            return () => document.removeEventListener("visibilitychange", listener);
        },
        addFocusListener(listener) {
            window.addEventListener("focus", listener);
            return () => window.removeEventListener("focus", listener);
        },
        addPageShowListener(listener) {
            window.addEventListener("pageshow", listener);
            return () => window.removeEventListener("pageshow", listener);
        },
        addOnlineListener(listener) {
            window.addEventListener("online", listener);
            return () => window.removeEventListener("online", listener);
        },
        setInterval(callback, delayMs) {
            return globalThis.setInterval(callback, delayMs);
        },
        clearInterval(id) {
            globalThis.clearInterval(id as ReturnType<typeof globalThis.setInterval>);
        },
        onError(error) {
            console.error("Couldn’t check for app updates:", error);
        },
    };
}

export function monitorPwaUpdates(
    registration: PwaUpdateRegistration,
    environment: PwaUpdateMonitorEnvironment = createBrowserUpdateEnvironment()
): PwaUpdateMonitor {
    const throttleMs = environment.throttleMs ?? PWA_UPDATE_THROTTLE_MS;
    const periodicMs = environment.periodicMs ?? PWA_UPDATE_PERIODIC_CHECK_MS;
    let lastCheckAt: number | null = null;
    let inFlight: Promise<void> | null = null;
    let disposed = false;

    const check = (options: { force?: boolean } = {}): Promise<void> => {
        if (disposed || !environment.isVisible()) return Promise.resolve();
        if (inFlight) return inFlight;
        const now = environment.now();
        if (
            !options.force &&
            lastCheckAt !== null &&
            now - lastCheckAt < throttleMs
        ) {
            return Promise.resolve();
        }
        lastCheckAt = now;
        const request: Promise<void> = Promise.resolve()
            .then(() => registration.update())
            .then(() => undefined)
            .catch((error: unknown) => {
                environment.onError?.(error);
            })
            .finally(() => {
                if (inFlight === request) inFlight = null;
            });
        inFlight = request;
        return request;
    };

    const unsubscribers = [
        environment.addVisibilityListener(() => {
            if (environment.isVisible()) void check();
        }),
        environment.addFocusListener(() => {
            void check();
        }),
        environment.addPageShowListener(() => {
            void check();
        }),
        environment.addOnlineListener(() => {
            void check();
        }),
    ];
    const timer = periodicMs > 0
        ? environment.setInterval(() => {
            void check();
        }, periodicMs)
        : null;

    return {
        check,
        dispose() {
            if (disposed) return;
            disposed = true;
            for (const unsubscribe of unsubscribers) unsubscribe();
            if (timer !== null) environment.clearInterval(timer);
        },
    };
}
