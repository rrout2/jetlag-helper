import { useEffect } from "react";

import type { MapStatusType } from "../consts/mapLayers";
import type { CluePoint } from "../utils/clues";
import type { MatchingSelection, QuestionDraft } from "../utils/questionDraft";
import {
    matchingDraft,
    radarDraft,
    thermometerDraft,
} from "../utils/questionDraftPlan";
import type { QuestionKind } from "../utils/questionLabels";

export type QuestionDraftSyncInput = {
    panelView: string | null;
    /** Editing a clue or correcting an awaiting question borrows the forms. */
    editing: boolean;
    hasActiveWalk: boolean;
    sync: (draft: QuestionDraft | null, kind: QuestionKind) => void;
    radarCenter: CluePoint | null;
    radarRadius: string;
    thermometerStart: CluePoint | null;
    thermometerFinish: CluePoint | null;
    thermometerTarget: string;
    matchingCategory: MapStatusType | null;
    matchingAnchor: CluePoint | null;
    matchingSelection: MatchingSelection | null;
};

/**
 * Mirror the one open new-question form into the persisted draft slot. A
 * borrowed editor/correction and a live Thermometer walk never write the slot,
 * so opening another surface cannot replace the seeker's saved draft.
 */
export function useQuestionDraftSync({
    panelView,
    editing,
    hasActiveWalk,
    sync,
    radarCenter,
    radarRadius,
    thermometerStart,
    thermometerFinish,
    thermometerTarget,
    matchingCategory,
    matchingAnchor,
    matchingSelection,
}: QuestionDraftSyncInput) {
    useEffect(() => {
        if (editing) return;
        if (panelView === "radar") {
            sync(radarDraft(radarCenter, radarRadius), "radar");
            return;
        }
        if (panelView === "thermometer") {
            if (hasActiveWalk) return;
            sync(
                thermometerDraft(thermometerStart, thermometerFinish, thermometerTarget),
                "thermometer"
            );
            return;
        }
        if (panelView === "matching") {
            sync(
                matchingDraft(
                    matchingCategory,
                    matchingAnchor,
                    matchingSelection
                        ? {
                            sourceKey: matchingSelection.sourceKey,
                            label: matchingSelection.label,
                            point: matchingSelection.point,
                        }
                        : null
                ),
                "matching"
            );
        }
    }, [
        panelView,
        editing,
        hasActiveWalk,
        sync,
        radarCenter,
        radarRadius,
        thermometerStart,
        thermometerFinish,
        thermometerTarget,
        matchingCategory,
        matchingAnchor,
        matchingSelection,
    ]);
}
