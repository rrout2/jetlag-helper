import { useEffect, useMemo, useRef } from "react";

import { useDelayedSave } from "../utils/localPersistence";
import { createSaveGate } from "../utils/saveGate";
import {
    saveDisplayPreferences,
    saveState,
    type DisplayPreferences,
    type SavedState,
} from "../utils/saveState";

export type SavedGameSnapshot = Omit<SavedState, "version">;

/**
 * Own the active game and display-preference writers for one Seeker mount:
 * one scoped save gate, debounced snapshots, synchronous game commits, and the
 * flush registered before a same-tab Hider route unmounts the Seeker.
 */
export function useSeekerPersistence(
    gameState: SavedGameSnapshot,
    preferences: DisplayPreferences,
    registerPersistenceFlush?: (flush: (() => void) | null) => void
) {
    const saveGate = useRef(createSaveGate()).current;
    const persistGame = useMemo(() => saveGate.guard(saveState), [saveGate]);
    const persistPreferences = useMemo(
        () => saveGate.guard(saveDisplayPreferences),
        [saveGate]
    );
    const { commit: commitGame, flush: flushGame } = useDelayedSave(
        gameState,
        persistGame
    );
    const { flush: flushPreferences } = useDelayedSave(
        preferences,
        persistPreferences
    );

    useEffect(() => {
        if (!registerPersistenceFlush) return;
        registerPersistenceFlush(() => {
            flushGame();
            flushPreferences();
        });
        return () => registerPersistenceFlush(null);
    }, [registerPersistenceFlush, flushGame, flushPreferences]);

    return {
        /** Persist a full active-game snapshot before exposing state that depends on it. */
        commitGame,
        /** Stop every guarded writer while local data is being cleared. */
        suspendSaves: saveGate.suspend,
    };
}
