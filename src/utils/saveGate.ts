/**
 * A scoped stop for the app's debounced writers.
 *
 * Clearing local data reloads the page while a pagehide flush is still armed
 * with the old game. A module-global flag made that state invisible and shared
 * by every caller. The app owns one gate instead, guards its writers with it,
 * and suspends only that gate while clearing.
 */

export type SaveGate = {
    readonly suspended: boolean;
    /** Stop every guarded writer, including a pagehide flush. */
    suspend(): void;
    /** Wrap a writer so it becomes a no-op once the gate is suspended. */
    guard<Args extends unknown[], Result>(
        write: (...args: Args) => Result
    ): (...args: Args) => Result | undefined;
};

export function createSaveGate(): SaveGate {
    let suspended = false;
    return {
        get suspended() {
            return suspended;
        },
        suspend() {
            suspended = true;
        },
        guard(write) {
            return (...args) => {
                if (!suspended) return write(...args);
                return undefined;
            };
        },
    };
}
