import type { Clue, CluePoint } from "../utils/clues";
import {
    walkProgressFraction,
    walkProgressMiles,
    walkReachedTarget,
    type ActiveWalk,
} from "../utils/liveWalk";
import type { QuestionFormsState, ThermometerEndpoint } from "../utils/questionForms";
import { sameThermometerPoint } from "../utils/thermometerQuestion";

type ThermometerWalkInput = {
    activeWalk: ActiveWalk | null;
    setActiveWalk: (walk: ActiveWalk | null) => void;
    start: CluePoint | null;
    finish: CluePoint | null;
    target: string;
    placing: ThermometerEndpoint | null;
    editingClue: Clue | null;
    editingPendingId: string | null;
    canStartWalk: boolean;
    canConfirmWalkFinish: boolean;
    targetMiles: number | null;
    trackedWalkLocation: CluePoint | null;
    clearDraft: () => void;
    resetThermometer: () => void;
    patch: (partial: Partial<QuestionFormsState>) => void;
    crosshairPoint: () => CluePoint | null;
};

/**
 * Thermometer walk and endpoint interactions. A live walk owns its fixed start
 * and target outside the draft slot; a borrowed clue editor or pending
 * correction edits its own form fields without touching that walk.
 */
export function useThermometerWalk({
    activeWalk,
    setActiveWalk,
    start,
    finish,
    target,
    placing,
    editingClue,
    editingPendingId,
    canStartWalk,
    canConfirmWalkFinish,
    targetMiles,
    trackedWalkLocation,
    clearDraft,
    resetThermometer,
    patch,
    crosshairPoint,
}: ThermometerWalkInput) {
    function startThermometerWalk() {
        if (!canStartWalk || !start || targetMiles === null) return;
        setActiveWalk({
            start: { ...start },
            target,
            finish: trackedWalkLocation ? { ...trackedWalkLocation } : null,
            finishSource: "live",
            finishConfirmed: false,
        });
        clearDraft();
        resetThermometer();
    }

    function confirmThermometerFinish() {
        if (!activeWalk || !canConfirmWalkFinish) return;
        setActiveWalk({ ...activeWalk, finishConfirmed: true });
        patch({ thermometerError: null });
    }

    /** Hand the finish back to the seeker without silently re-confirming it. */
    function adjustThermometerFinish() {
        if (!activeWalk) return;
        setActiveWalk({
            ...activeWalk,
            finishConfirmed: false,
            finishSource: "manual",
        });
        patch({ thermometerPlacing: null, thermometerError: null });
    }

    /** Cancelling removes only the walk; a separate draft stays untouched. */
    function cancelThermometerWalk() {
        setActiveWalk(null);
        patch({
            thermometerPlacing: null,
            thermometerError: null,
            thermometerPreviewAnswer: "keep",
        });
    }

    function placeThermometerEndpoint(point: CluePoint) {
        if (!placing) return;
        if (
            activeWalk &&
            editingClue?.kind !== "thermometer" &&
            editingPendingId === null
        ) {
            // A live walk keeps its start fixed; only the finish may be
            // corrected, and a manual correction still needs confirming.
            if (placing !== "finish") return;
            if (sameThermometerPoint(point, activeWalk.start)) {
                patch({ thermometerError: "Start and finish must be different points." });
                return;
            }
            setActiveWalk({
                ...activeWalk,
                finish: { ...point },
                finishSource: "manual",
                finishConfirmed: false,
            });
            patch({ thermometerPlacing: null, thermometerError: null });
            return;
        }
        const other = placing === "start" ? finish : start;
        if (other && sameThermometerPoint(point, other)) {
            patch({ thermometerError: "Start and finish must be different points." });
            return;
        }
        patch(placing === "start"
            ? { thermometerStart: point, thermometerPlacing: null, thermometerError: null }
            : { thermometerFinish: point, thermometerPlacing: null, thermometerError: null });
    }

    function confirmThermometerCrosshair() {
        const point = crosshairPoint();
        if (!point) return;
        placeThermometerEndpoint(point);
    }

    function changeThermometerTarget(value: string) {
        if (
            editingClue?.kind === "thermometer" ||
            editingPendingId !== null
        ) {
            patch({ thermometerTarget: value });
        } else if (activeWalk) {
            setActiveWalk({ ...activeWalk, target: value });
        } else {
            patch({ thermometerTarget: value });
        }
    }

    return {
        startThermometerWalk,
        confirmThermometerFinish,
        adjustThermometerFinish,
        cancelThermometerWalk,
        placeThermometerEndpoint,
        confirmThermometerCrosshair,
        changeThermometerTarget,
        liveWalkProgress: activeWalk ? walkProgressMiles(activeWalk) : null,
        liveWalkFraction: activeWalk ? walkProgressFraction(activeWalk) : null,
        liveWalkReachedTarget: activeWalk ? walkReachedTarget(activeWalk) : false,
    };
}
