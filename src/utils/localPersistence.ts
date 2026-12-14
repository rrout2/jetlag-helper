import { useEffect, useLayoutEffect, useRef } from "react";

export const SAVE_DELAY_MS = 1_000;

/**
 * Debounces `save` for `value`, and flushes the latest value when the page is
 * hidden or closed. The ref is updated in a layout effect so a page exit that
 * follows a rendered change cannot write the previous value.
 */
export function useDelayedSave<T>(value: T, save: (value: T) => void) {
    const latest = useRef({ value, save });

    useLayoutEffect(() => {
        latest.current = { value, save };
        const timer = setTimeout(() => save(value), SAVE_DELAY_MS);
        return () => clearTimeout(timer);
    }, [value, save]);

    useEffect(() => {
        const flush = () => latest.current.save(latest.current.value);
        const onVisibilityChange = () => {
            if (document.visibilityState === "hidden") flush();
        };
        window.addEventListener("pagehide", flush);
        document.addEventListener("visibilitychange", onVisibilityChange);
        return () => {
            window.removeEventListener("pagehide", flush);
            document.removeEventListener("visibilitychange", onVisibilityChange);
        };
    }, []);
}
