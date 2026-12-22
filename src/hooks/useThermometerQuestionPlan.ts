import { useMemo } from "react";

import type { Area, Clue, CluePoint } from "../utils/clues";
import type { ActiveWalk } from "../utils/liveWalk";
import {
    previewQuestionOutcomes,
    type ConfiguredQuestion,
    type QuestionAnswer,
} from "../utils/questionOutcome";
import {
    parseThermometerTarget,
    sameThermometerPoint,
    thermometerDistanceMiles,
    thermometerEditGeometryVersion,
    thermometerQuestion,
    thermometerSides,
} from "../utils/thermometerQuestion";

type ThermometerQuestionPlanInput = {
    /** Live form values for the Thermometer panel. */
    start: CluePoint | null;
    finish: CluePoint | null;
    target: string;
    error: string | null;
    placing: boolean;
    previewAnswer: QuestionAnswer | null;
    /** The confirmed live walk, which owns its endpoints until cleared. */
    activeWalk: ActiveWalk | null;
    editingClueId: string | null;
    editingPendingId: string | null;
    editingThermometer: Extract<Clue, { kind: "thermometer" }> | null;
    previewClues: readonly Clue[];
    playableArea: Area | null;
    panelView: string | null;
};

/**
 * Resolve the effective Thermometer configuration (live walk, manual draft or
 * borrowed correction/editor), its geographic sides, preview outcomes and the
 * rules that decide which actions are currently allowed.
 */
export function useThermometerQuestionPlan({
    start,
    finish,
    target,
    error,
    placing,
    previewAnswer,
    activeWalk,
    editingClueId,
    editingPendingId,
    editingThermometer,
    previewClues,
    playableArea,
    panelView,
}: ThermometerQuestionPlanInput) {
    // A live walk owns its fixed start and target, so panel fields and map
    // geometry read the walk while it exists and the manual draft otherwise.
    // Correcting a recorded clue borrows the same fields without touching the
    // walk or any open draft.
    const borrowingForm = editingThermometer !== null || editingPendingId !== null;
    const startPoint = borrowingForm
        ? start
        : activeWalk ? activeWalk.start : start;
    const finishPoint = borrowingForm
        ? finish
        : activeWalk ? activeWalk.finish : finish;
    const targetValue = borrowingForm
        ? target
        : activeWalk ? activeWalk.target : target;
    const targetMiles = parseThermometerTarget(targetValue);
    const miles = startPoint && finishPoint
        ? thermometerDistanceMiles(startPoint, finishPoint)
        : null;
    const coincident = startPoint !== null &&
        finishPoint !== null &&
        sameThermometerPoint(startPoint, finishPoint);
    const geometry = thermometerEditGeometryVersion(
        editingThermometer?.thermometer,
        startPoint,
        finishPoint
    );
    const sideAreas = useMemo(
        () => startPoint && finishPoint
            ? thermometerSides(startPoint, finishPoint, geometry)
            : null,
        [startPoint, finishPoint, geometry]
    );
    const question = useMemo<ConfiguredQuestion | null>(
        () => startPoint && finishPoint && targetMiles !== null
            ? thermometerQuestion(startPoint, finishPoint, targetMiles, geometry)
            : null,
        [startPoint, finishPoint, targetMiles, geometry]
    );
    const outcomes = useMemo(() => {
        if (!question || !playableArea) return null;
        return previewQuestionOutcomes(question, previewClues, playableArea);
    }, [question, playableArea, previewClues]);
    const outcomeArea =
        panelView === "thermometer" && outcomes && previewAnswer !== null
            ? outcomes[previewAnswer].area
            : null;
    const panelError = error ??
        (coincident ? "Start and finish must be different points." : null);
    const canStartWalk = activeWalk === null &&
        editingClueId === null &&
        editingPendingId === null &&
        start !== null &&
        targetMiles !== null;
    const canConfirmWalkFinish = activeWalk !== null &&
        !activeWalk.finishConfirmed &&
        finishPoint !== null &&
        !coincident;
    const canAnswer = question !== null &&
        targetMiles !== null &&
        !coincident &&
        !placing &&
        panelError === null &&
        (activeWalk === null || activeWalk.finishConfirmed || editingPendingId !== null);

    return {
        startPoint,
        finishPoint,
        targetValue,
        targetMiles,
        miles,
        coincident,
        geometry,
        sideAreas,
        question,
        outcomes,
        outcomeArea,
        panelError,
        canStartWalk,
        canConfirmWalkFinish,
        canAnswer,
    };
}
