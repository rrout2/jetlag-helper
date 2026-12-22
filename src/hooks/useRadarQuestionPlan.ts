import { useMemo } from "react";

import {
    parseRadarRadius,
    radarArea,
    type Area,
    type Clue,
    type CluePoint,
} from "../utils/clues";
import {
    previewQuestionOutcomes,
    type ConfiguredQuestion,
    type QuestionAnswer,
} from "../utils/questionOutcome";

type RadarQuestionPlanInput = {
    center: CluePoint | null;
    radius: string;
    previewAnswer: QuestionAnswer | null;
    previewClues: readonly Clue[];
    playableArea: Area | null;
    panelView: string | null;
};

/**
 * Derive the live Radar question, its map preview and both outcome regions
 * from the Radar form fields. Preview outcomes recalculate against the clues
 * excluding any clue currently being edited.
 */
export function useRadarQuestionPlan({
    center,
    radius,
    previewAnswer,
    previewClues,
    playableArea,
    panelView,
}: RadarQuestionPlanInput) {
    const radiusMiles = parseRadarRadius(radius);
    const preview = useMemo(
        () => center && radiusMiles !== null && playableArea
            ? radarArea(center, radiusMiles, playableArea)
            : null,
        [center, radiusMiles, playableArea]
    );
    const question = useMemo<ConfiguredQuestion | null>(
        () => center && radiusMiles !== null
            ? { kind: "radar", center, radiusMiles }
            : null,
        [center, radiusMiles]
    );
    const outcomes = useMemo(() => {
        if (!question || !playableArea) return null;
        return previewQuestionOutcomes(question, previewClues, playableArea);
    }, [question, playableArea, previewClues]);
    const outcomeArea =
        panelView === "radar" && outcomes && previewAnswer !== null
            ? outcomes[previewAnswer].area
            : null;
    return { radiusMiles, preview, question, outcomes, outcomeArea };
}
