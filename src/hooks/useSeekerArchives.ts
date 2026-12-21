import { useCallback, useState } from "react";

import {
    appendArchive,
    archiveGame,
    clearLocalData,
    deleteArchive,
    loadArchives,
    restoreGameSnapshot,
    saveArchives,
    type GameArchive,
} from "../utils/gameArchives";
import {
    clearSavedGameRecord,
    isFutureSaveVersion,
    loadSavedGameRecord,
    loadSavedState,
    saveState,
    type SavedState,
} from "../utils/saveState";
import type { SavedGameSnapshot } from "./useSeekerPersistence";

type SeekerArchivesInput = {
    gameState: SavedGameSnapshot;
    remainingFraction: number | null;
    /** Load a restored game record into the live Seeker state. */
    applyRestoredGame: (saved: SavedState) => void;
    /** Clear every live game/transient surface for a fresh game. */
    resetForNewGame: () => void;
    suspendSaves: () => void;
};

/**
 * Past-game archives and local-data controls. Starting a new game archives the
 * active record first; restoring a game writes it back and replaces the live
 * state; deleting an archive never touches the active game.
 */
export function useSeekerArchives({
    gameState,
    remainingFraction,
    applyRestoredGame,
    resetForNewGame,
    suspendSaves,
}: SeekerArchivesInput) {
    const [archives, setArchives] = useState<GameArchive[]>(loadArchives);
    const [viewedArchiveId, setViewedArchiveId] = useState<string | null>(null);
    const [clearDataOpen, setClearDataOpen] = useState(false);
    const [pendingDeleteArchiveId, setPendingDeleteArchiveId] = useState<string | null>(null);
    const pendingDeleteArchive = pendingDeleteArchiveId === null
        ? null
        : archives.find((archive) => archive.id === pendingDeleteArchiveId) ?? null;

    function startNewGame() {
        // Recheck storage in case another tab has upgraded the game.
        if (isFutureSaveVersion(loadSavedGameRecord()?.version)) return false;
        const archive = archiveGame(gameState, remainingFraction);
        if (archive) {
            const next = appendArchive(archives, archive);
            saveArchives(next);
            setArchives(next);
        }
        // Drop any fields only known to later tickets along with this game.
        clearSavedGameRecord();
        saveState({ clues: [], pendingQuestions: [] });
        resetForNewGame();
        setViewedArchiveId(null);
        return true;
    }

    function restoreArchive(archive: GameArchive) {
        const displaced = archiveGame(gameState, remainingFraction);
        const remainingArchives = deleteArchive(archives, archive.id);
        const next = displaced
            ? appendArchive(remainingArchives, displaced)
            : remainingArchives;
        if (!restoreGameSnapshot(archive)) return;
        const restored = loadSavedState();
        if (!restored) return;
        saveArchives(next);
        setArchives(next);
        applyRestoredGame(restored);
        setViewedArchiveId(null);
    }

    function requestRemoveArchive(id: string) {
        setPendingDeleteArchiveId(id);
    }

    function cancelRemoveArchive() {
        setPendingDeleteArchiveId(null);
    }

    function removeArchive(id: string) {
        const next = deleteArchive(archives, id);
        saveArchives(next);
        setArchives(next);
        setViewedArchiveId((current) => current === id ? null : current);
    }

    function confirmRemoveArchive() {
        if (pendingDeleteArchive === null) return;
        removeArchive(pendingDeleteArchive.id);
        setPendingDeleteArchiveId(null);
    }

    function confirmClearLocalData() {
        // Stop the debounced writers before the reload so the pagehide flush
        // cannot write the old game back after clearing.
        suspendSaves();
        clearLocalData();
        setClearDataOpen(false);
        window.location.reload();
    }

    const toggleArchive = useCallback((id: string) => {
        setViewedArchiveId((current) => current === id ? null : id);
    }, []);

    return {
        archives,
        viewedArchiveId,
        toggleArchive,
        startNewGame,
        restoreArchive,
        pendingDeleteArchive,
        requestRemoveArchive,
        cancelRemoveArchive,
        confirmRemoveArchive,
        clearDataOpen,
        setClearDataOpen,
        confirmClearLocalData,
    };
}
