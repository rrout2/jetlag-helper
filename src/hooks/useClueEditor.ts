import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";

import { clueArea, type Area, type Clue } from "../utils/clues";
import type { QuestionKind } from "../utils/questionLabels";
import type { PanelView } from "../utils/seekerPanelPresentation";

type ClueEditorInput = {
    clues: Clue[];
    playableArea: Area | null;
    setClues: Dispatch<SetStateAction<Clue[]>>;
    resetAll: () => void;
    loadClue: (clue: Clue) => void;
    setPanelView: Dispatch<SetStateAction<PanelView | null>>;
    setReplacingKind: Dispatch<SetStateAction<QuestionKind | null>>;
    clearFocusAndNotices: () => void;
    clearPendingDetail: () => void;
};

/**
 * Recorded-clue inspection and editing: which clue is highlighted on the map
 * and which one is borrowing the shared question editor. Editing never touches
 * the saved draft or the live walk; only Save writes a corrected clue back.
 */
export function useClueEditor({
    clues,
    playableArea,
    setClues,
    resetAll,
    loadClue,
    setPanelView,
    setReplacingKind,
    clearFocusAndNotices,
    clearPendingDetail,
}: ClueEditorInput) {
    const [inspectedClueId, setInspectedClueId] = useState<string | null>(null);
    const [editingClueId, setEditingClueId] = useState<string | null>(null);
    const [pendingRemoveClueId, setPendingRemoveClueId] = useState<string | null>(null);

    const inspectedClue = inspectedClueId === null
        ? null
        : clues.find((clue) => clue.id === inspectedClueId) ?? null;
    const editingClue = editingClueId === null
        ? null
        : clues.find((clue) => clue.id === editingClueId) ?? null;
    const pendingRemoveClue = pendingRemoveClueId === null
        ? null
        : clues.find((clue) => clue.id === pendingRemoveClueId) ?? null;
    const editingRadarId = editingClue?.kind === "radar" ? editingClue.id : null;
    const inspectedClueArea = inspectedClue && playableArea
        ? clueArea(inspectedClue, playableArea)
        : null;
    // Editing a clue previews the recalculation without its old version.
    const previewClues = useMemo(
        () => editingClueId === null
            ? clues
            : clues.filter((clue) => clue.id !== editingClueId),
        [clues, editingClueId]
    );

    useEffect(() => {
        // Deleting or replacing the inspected clue must clear its map highlight.
        if (inspectedClueId !== null && !clues.some((clue) => clue.id === inspectedClueId)) {
            setInspectedClueId(null);
        }
        // A clue cannot stay in an editor after it has been deleted or replaced.
        if (editingClueId !== null && !clues.some((clue) => clue.id === editingClueId)) {
            setEditingClueId(null);
        }
        if (pendingRemoveClueId !== null &&
            !clues.some((clue) => clue.id === pendingRemoveClueId)) {
            setPendingRemoveClueId(null);
        }
    }, [clues, inspectedClueId, editingClueId, pendingRemoveClueId]);

    function updateClue(updated: Clue) {
        setClues((current) => current.map((clue) =>
            clue.id === updated.id ? updated : clue
        ));
    }

    function requestRemoveClue(id: string) {
        setPendingRemoveClueId(id);
    }

    function cancelRemoveClue() {
        setPendingRemoveClueId(null);
    }

    function confirmRemoveClue() {
        if (pendingRemoveClue === null) return;
        setClues((current) => current.filter((clue) => clue.id !== pendingRemoveClue.id));
        setPendingRemoveClueId(null);
    }

    /** Clear only the borrowed editor fields; saved drafts and walks stay put. */
    function resetClueEditFields() {
        setEditingClueId(null);
        resetAll();
    }

    function clearEditingClue() {
        setEditingClueId(null);
    }

    /** Persist an in-place correction without moving the answer in history. */
    function finishClueEdit(updated: Clue) {
        updateClue(updated);
        resetClueEditFields();
        setInspectedClueId(updated.id);
        setPanelView("clues");
    }

    function cancelClueEdit() {
        resetClueEditFields();
        setPanelView("clues");
    }

    function editClue(clue: Clue) {
        setEditingClueId(clue.id);
        clearFocusAndNotices();
        setInspectedClueId(clue.id);
        setReplacingKind(null);
        loadClue(clue);
        setPanelView(clue.kind);
    }

    function inspectClueFromMap(id: string) {
        setReplacingKind(null);
        clearPendingDetail();
        setInspectedClueId(id);
        setPanelView("clues");
    }

    return {
        inspectedClueId,
        setInspectedClueId,
        editingClueId,
        editingClue,
        editingRadarId,
        inspectedClueArea,
        previewClues,
        updateClue,
        pendingRemoveClue,
        requestRemoveClue,
        cancelRemoveClue,
        confirmRemoveClue,
        resetClueEditFields,
        clearEditingClue,
        finishClueEdit,
        cancelClueEdit,
        editClue,
        inspectClueFromMap,
    };
}
