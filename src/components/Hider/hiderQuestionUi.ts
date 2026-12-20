import type { CluePoint } from "../../utils/clues.ts";
import type { LocationStatus } from "../../utils/pointPlacement.ts";
import type { PanelPlacement } from "../SeekerPanel/SeekerPanel";

const CROSSHAIR_DIRECTION_ADJUSTING = "Move map to adjust pin, then confirm.";
const CROSSHAIR_DIRECTION_PLACING = "Move map under crosshair, then confirm.";
const CROSSHAIR_CONFIRM_LABEL = "Confirm pin";
export const HIDER_CONFIRM_PIN_TEST_ID = "hider-confirm-pin";
export const HIDER_CANCEL_PIN_TEST_ID = "hider-cancel-pin";

export type HiderQuestionPinState =
    | "candidate"
    | "confirmed"
    | "none"
    | LocationStatus;

export type HiderStep = "location" | "answer" | "confirm" | "share";
type HiderFlowStep = Exclude<HiderStep, "confirm">;

export const HIDER_STEP_LABELS: Record<HiderFlowStep, string> = {
    location: "Location",
    answer: "Answer",
    share: "Share",
};

/** Confirmation is part of the answer decision, not a separate progress stop. */
export function hiderFlowStepFor(screen: HiderStep): HiderFlowStep {
    return screen === "confirm" ? "answer" : screen;
}

/** A manual answer skips the private location step completely. */
export function hiderFlowSteps(hasLocationStep: boolean): HiderFlowStep[] {
    return hasLocationStep ? ["location", "answer", "share"] : ["answer", "share"];
}

export function crosshairPlacementCopy(
    adjustingPin: boolean
): Pick<
    PanelPlacement,
    "direction" | "confirmLabel" | "confirmTestId" | "cancelTestId"
> {
    return {
        direction: adjustingPin
            ? CROSSHAIR_DIRECTION_ADJUSTING
            : CROSSHAIR_DIRECTION_PLACING,
        confirmLabel: CROSSHAIR_CONFIRM_LABEL,
        confirmTestId: HIDER_CONFIRM_PIN_TEST_ID,
        cancelTestId: HIDER_CANCEL_PIN_TEST_ID,
    };
}

export function hiderQuestionPinState(
    isPlacing: boolean,
    candidate: CluePoint | null,
    hiderLocation: CluePoint | null,
    locationStatus: LocationStatus
): HiderQuestionPinState {
    if (isPlacing) return candidate ? "candidate" : locationStatus;
    return hiderLocation ? "confirmed" : "none";
}
