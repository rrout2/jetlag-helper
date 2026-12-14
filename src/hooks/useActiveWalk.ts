import { useCallback, useState } from "react";
import {
    clearActiveWalk,
    loadActiveWalk,
    saveActiveWalk,
    type ActiveWalk,
} from "../utils/liveWalk.ts";

/**
 * A live Thermometer walk. It deliberately lives outside the draft slot, so
 * closing the panel, asking another question or answering one never interrupts
 * it. Every write updates storage at the same moment as React state.
 */
export function useActiveWalk() {
    const [activeWalk, setWalk] = useState<ActiveWalk | null>(loadActiveWalk);

    const setActiveWalk = useCallback((next: ActiveWalk | null) => {
        if (next) saveActiveWalk(next);
        else clearActiveWalk();
        setWalk(next);
    }, []);

    const adopt = useCallback(() => {
        setWalk(loadActiveWalk());
    }, []);

    return { activeWalk, setActiveWalk, adopt };
}
