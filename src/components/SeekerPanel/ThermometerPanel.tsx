import { useRef } from "react";

import type { CluePoint } from "../../utils/clues";
import type { LocationStatus } from "../../utils/pointPlacement";
import type { QuestionAnswer, QuestionPreview } from "../../utils/questionOutcome";
import type { ThermometerEndpoint } from "../../utils/questionForms";
import {
    DEFAULT_THERMOMETER_TARGET,
    THERMOMETER_PRESETS,
} from "../../utils/thermometerQuestion";
import { formatRemainingPercent } from "../RemainingAreaBadge/RemainingAreaBadge";
import styles from "./panel.module.css";

export type { ThermometerEndpoint };

export type ThermometerPanelProps = {
    start: CluePoint | null;
    finish: CluePoint | null;
    target: string;
    onTargetChange: (value: string) => void;
    placing: ThermometerEndpoint | null;
    onPlace: (endpoint: ThermometerEndpoint | null) => void;
    onConfirmCrosshair: () => void;
    crosshairMode: boolean;
    locationStatus: LocationStatus;
    distanceMiles: number | null;
    targetMiles: number | null;
    error: string | null;
    preview: QuestionPreview | null;
    previewAnswer: QuestionAnswer;
    onPreviewAnswerChange: (answer: QuestionAnswer) => void;
    /** A walk already promoted out of the draft slot; its start is fixed. */
    liveWalk: boolean;
    walkConfirmed: boolean;
    walkProgressMiles: number | null;
    walkProgressFraction: number | null;
    walkReachedTarget: boolean;
    walkLocationStatus: LocationStatus;
    canStartWalk: boolean;
    onStartWalk: () => void;
    canConfirmFinish: boolean;
    onConfirmFinish: () => void;
    onAdjustFinish: () => void;
    onCancelWalk: () => void;
    canAnswer: boolean;
    onAnswer: (answer: QuestionAnswer) => void;
    onSetAside: () => void;
    onDiscard: () => void;
    /** Correct an awaiting question; the original stays open until replaced. */
    correctingPending?: boolean;
    replaceError?: string | null;
    onReplacePending?: () => void;
    onCancelCorrection?: () => void;
    /** The panel is correcting a recorded clue rather than configuring a draft. */
    editing: boolean;
    canSaveEdits: boolean;
    onSaveEdits: () => void;
    onCancelEdit: () => void;
};

function coords(point: CluePoint): string {
    return `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`;
}

function endpointLabel(endpoint: ThermometerEndpoint): string {
    return endpoint === "start" ? "start" : "finish";
}

function locationHelp(
    status: LocationStatus,
    start: CluePoint | null
): string | null {
    if (start) return null;
    switch (status) {
        case "locating":
            return "Finding your location for the start…";
        case "denied":
            return "Location access is off. Place the start on the map.";
        case "unavailable":
            return "Location is unavailable. Place the start on the map.";
        default:
            return "Place the start on the map or use your location.";
    }
}

function walkLocationHelp(status: LocationStatus): string {
    switch (status) {
        case "denied":
            return "Location access is off. Place the finish on the map to complete the walk.";
        case "unavailable":
            return "Location is unavailable. Place the finish on the map to complete the walk.";
        case "locating":
            return "Finding your live location for the walk…";
        default:
            return "Waiting for a live location. Place the finish on the map if needed.";
    }
}

/** Configure a manual Thermometer walk and preview Hotter or Colder. */
export default function ThermometerPanel({
    start,
    finish,
    target,
    onTargetChange,
    placing,
    onPlace,
    onConfirmCrosshair,
    crosshairMode,
    locationStatus,
    distanceMiles,
    targetMiles,
    error,
    preview,
    previewAnswer,
    onPreviewAnswerChange,
    liveWalk,
    walkConfirmed,
    walkProgressMiles,
    walkProgressFraction,
    walkReachedTarget,
    walkLocationStatus,
    canStartWalk,
    onStartWalk,
    canConfirmFinish,
    onConfirmFinish,
    onAdjustFinish,
    onCancelWalk,
    canAnswer,
    onAnswer,
    onSetAside,
    onDiscard,
    correctingPending = false,
    replaceError = null,
    onReplacePending,
    onCancelCorrection,
    editing,
    canSaveEdits,
    onSaveEdits,
    onCancelEdit,
}: ThermometerPanelProps) {
    const customTarget = useRef<HTMLInputElement>(null);
    const targetError = target.trim() !== "" && targetMiles === null;

    const direction = placing
        ? crosshairMode
            ? `Move the map under the crosshair, then confirm the ${endpointLabel(placing)}.`
            : `Click the map to place the ${endpointLabel(placing)}.`
        : editing
            ? start && finish
                ? "Correct the recorded walk and target. Save keeps its place in history; cancel leaves it unchanged."
                : "Place both endpoints to correct the recorded walk."
            : correctingPending
                ? "Correct the awaiting walk. Replace retires the original and gives you a new link."
                : liveWalk
                ? !finish
                    ? walkLocationHelp(walkLocationStatus)
                    : walkConfirmed
                        ? "Finish confirmed. Answer Hotter or Colder, or set the confirmed walk aside."
                        : "Live progress from your fixed start. Confirm the finish only when you are ready."
                : !start
                    ? locationHelp(locationStatus, start) ?? "Place the start on the map."
                    : !finish
                        ? "Start pinned. Place the finish on the map."
                        : "Both endpoints pinned. Preview each answer before recording it.";

    return (
        <div data-testid="thermometer-panel">
            <p className={styles.direction} data-testid="thermometer-directions">
                {direction}
            </p>

            <div className={styles.center} data-testid="thermometer-start-status">
                <span>Start · fixed</span>
                {start ? (
                    <span className={styles.coords}>{coords(start)}</span>
                ) : (
                    <em>not pinned</em>
                )}
            </div>
            {!liveWalk && (
                <div className={styles.actions}>
                    <button
                        type="button"
                        className={styles.button}
                        aria-pressed={placing === "start"}
                        onClick={() => onPlace(placing === "start" ? null : "start")}
                        data-testid="thermometer-place-start"
                    >
                        {placing === "start"
                            ? "Picking start…"
                            : start
                                ? "Re-place start"
                                : "Set start"}
                    </button>
                    {placing === "start" && crosshairMode && (
                        <button
                            type="button"
                            className={styles.button}
                            onClick={onConfirmCrosshair}
                            data-testid="thermometer-confirm-crosshair"
                        >
                            Confirm start
                        </button>
                    )}
                </div>
            )}

            <div className={styles.center} data-testid="thermometer-finish-status">
                <span>Finish</span>
                {finish ? (
                    <span className={styles.coords}>{coords(finish)}</span>
                ) : (
                    <em>{liveWalk ? "waiting for location" : "not pinned"}</em>
                )}
                {liveWalk && finish && (
                    <em>{walkConfirmed ? "confirmed" : "not confirmed"}</em>
                )}
            </div>
            <div className={styles.actions}>
                {liveWalk ? (
                    walkConfirmed ? (
                        <button
                            type="button"
                            className={styles.button}
                            onClick={onAdjustFinish}
                            data-testid="thermometer-adjust-finish"
                        >
                            Adjust finish
                        </button>
                    ) : (
                        <>
                            <button
                                type="button"
                                className={styles.button}
                                aria-pressed={placing === "finish"}
                                onClick={() => onPlace(placing === "finish" ? null : "finish")}
                                data-testid="thermometer-place-finish"
                            >
                                {placing === "finish"
                                    ? "Picking finish…"
                                    : finish
                                        ? "Correct finish"
                                        : "Place finish"}
                            </button>
                            <button
                                type="button"
                                className={styles.button}
                                disabled={!canConfirmFinish}
                                onClick={onConfirmFinish}
                                data-testid="thermometer-confirm-finish"
                            >
                                Confirm finish
                            </button>
                        </>
                    )
                ) : (
                    <button
                        type="button"
                        className={styles.button}
                        aria-pressed={placing === "finish"}
                        onClick={() => onPlace(placing === "finish" ? null : "finish")}
                        data-testid="thermometer-place-finish"
                    >
                        {placing === "finish"
                            ? "Picking finish…"
                            : finish
                                ? "Re-place finish"
                                : "Set finish"}
                    </button>
                )}
                {placing === "finish" && crosshairMode && (
                    <button
                        type="button"
                        className={styles.button}
                        onClick={onConfirmCrosshair}
                        data-testid="thermometer-confirm-crosshair"
                    >
                        Confirm finish
                    </button>
                )}
                {placing && !crosshairMode && (
                    <button
                        type="button"
                        className={styles.text}
                        onClick={() => onPlace(null)}
                        data-testid="thermometer-cancel-pick"
                    >
                        Cancel pick
                    </button>
                )}
            </div>

            {liveWalk ? (
                <div className={styles.center} data-testid="thermometer-progress">
                    <span>Live progress · straight line</span>
                    <strong>
                        {walkProgressMiles === null
                            ? "Waiting for your location…"
                            : `${walkProgressMiles.toFixed(2)} mi${
                                targetMiles === null ? "" : ` of ${targetMiles} mi`
                            }`}
                    </strong>
                    {walkProgressFraction !== null && (
                        <span className={styles.coords}>
                            {Math.round(walkProgressFraction * 100)}% of the target
                        </span>
                    )}
                </div>
            ) : (
                <p className={styles.hint} data-testid="thermometer-distance" aria-live="polite">
                    {distanceMiles === null
                        ? "Place both endpoints to measure the walk."
                        : targetMiles === null
                            ? `${distanceMiles.toFixed(2)} mi between endpoints.`
                            : `${distanceMiles.toFixed(2)} mi between endpoints · ${targetMiles} mi target${
                                distanceMiles >= targetMiles ? " reached" : ""
                            }.`}
                </p>
            )}
            {liveWalk && walkReachedTarget && !walkConfirmed && (
                <p
                    className={styles.hint}
                    role="status"
                    data-testid="thermometer-target-reached"
                >
                    Target reached — confirm the finish when you are ready. The walk never
                    finishes on its own.
                </p>
            )}

            <span className={styles.label}>Target · miles</span>
            <div
                className={styles.presets}
                role="group"
                aria-label="Thermometer target"
                data-testid="thermometer-targets"
            >
                {THERMOMETER_PRESETS.map((miles) => (
                    <button
                        key={miles}
                        type="button"
                        className={targetMiles === miles ? styles.selected : undefined}
                        aria-pressed={targetMiles === miles}
                        aria-label={`${miles} ${miles === 1 ? "mile" : "miles"}`}
                        onClick={() => onTargetChange(String(miles))}
                        data-testid="thermometer-target"
                        data-target-miles={miles}
                    >
                        {miles === 0.5 ? "½" : miles}
                    </button>
                ))}
                <button
                    type="button"
                    data-testid="thermometer-target-custom"
                    onClick={() => {
                        customTarget.current?.focus();
                        customTarget.current?.select();
                    }}
                >
                    Custom
                </button>
            </div>
            <div className={styles.custom}>
                <label htmlFor="thermometer-target-input">Custom</label>
                <input
                    id="thermometer-target-input"
                    ref={customTarget}
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    value={target}
                    aria-invalid={targetError || undefined}
                    onChange={(event) => onTargetChange(event.currentTarget.value)}
                    data-testid="thermometer-target-input"
                />
                <span aria-hidden>mi</span>
                {target !== DEFAULT_THERMOMETER_TARGET && (
                    <button
                        type="button"
                        className={styles.text}
                        onClick={() => onTargetChange(DEFAULT_THERMOMETER_TARGET)}
                        data-testid="thermometer-target-reset"
                    >
                        Reset
                    </button>
                )}
            </div>
            <p
                className={targetError ? styles.error : styles.hint}
                aria-live="polite"
                data-testid={targetError ? "thermometer-target-error" : "thermometer-target-hint"}
            >
                {targetError
                    ? "Enter a positive number of miles."
                    : targetMiles === null
                        ? "Choose a preset or enter custom miles."
                        : `${targetMiles} mi target · preview on the map.`}
            </p>

            {!liveWalk && !editing && (
                <div className={styles.actions}>
                    <button
                        type="button"
                        className={styles.button}
                        disabled={!canStartWalk}
                        onClick={onStartWalk}
                        data-testid="thermometer-start-walk"
                    >
                        Start live walk
                    </button>
                </div>
            )}

            {error && (
                <p className={styles.error} role="alert" data-testid="thermometer-error">
                    {error}
                </p>
            )}

            {preview && (
                <div
                    className={styles.outcomes}
                    role="group"
                    aria-label="Preview each answer without recording it"
                    data-testid="thermometer-outcomes"
                >
                    <span className={styles.label}>Preview · share of current area</span>
                    <div className={styles.outcomeButtons}>
                        {([
                            ["keep", "Hotter"],
                            ["exclude", "Colder"],
                        ] as const).map(([answer, label]) => {
                            const outcome = preview[answer];
                            const share = outcome.fractionOfCurrent === null
                                ? "—"
                                : `${formatRemainingPercent(outcome.fractionOfCurrent)} remains`;
                            return (
                                <button
                                    key={answer}
                                    type="button"
                                    className={styles.outcomeButton}
                                    aria-pressed={previewAnswer === answer}
                                    onClick={() => onPreviewAnswerChange(answer)}
                                    data-testid={`thermometer-preview-${answer}`}
                                >
                                    <span>{label} preview</span>
                                    <strong>{share}</strong>
                                </button>
                            );
                        })}
                    </div>
                    <p className={styles.hint} data-testid="thermometer-preview-note">
                        Hotter keeps the finish side; Colder keeps the start side. No clue is
                        recorded until you answer.
                    </p>
                </div>
            )}

            {liveWalk && !walkConfirmed && (
                <p className={styles.hint} data-testid="thermometer-confirm-hint">
                    Confirm the finish to enable answers. Moving back towards the start
                    reduces progress instead of adding another leg.
                </p>
            )}

            {correctingPending && replaceError && (
                <p
                    className={styles.error}
                    role="alert"
                    data-testid="thermometer-replace-error"
                >
                    {replaceError}
                </p>
            )}

            <div
                className={styles.answers}
                role="group"
                aria-label="Record the hider's answer"
            >
                {editing ? (
                    <button
                        type="button"
                        disabled={!canSaveEdits}
                        onClick={onSaveEdits}
                        data-testid="thermometer-save-edits"
                    >
                        <span>Save</span>
                        <strong>changes</strong>
                    </button>
                ) : correctingPending ? (
                    <button
                        type="button"
                        disabled={!canAnswer}
                        onClick={onReplacePending}
                        data-testid="thermometer-replace-pending"
                    >
                        <span aria-hidden="true">Replace</span>
                        <strong>Replace question</strong>
                    </button>
                ) : (
                    <>
                        <button
                            type="button"
                            disabled={!canAnswer}
                            onClick={() => onAnswer("keep")}
                            data-testid="thermometer-save-hotter"
                        >
                            <span>Answer</span>
                            <strong>Hotter</strong>
                        </button>
                        <button
                            type="button"
                            disabled={!canAnswer}
                            onClick={() => onAnswer("exclude")}
                            data-testid="thermometer-save-colder"
                        >
                            <span>Answer</span>
                            <strong>Colder</strong>
                        </button>
                    </>
                )}
            </div>

            {canAnswer && !editing && !correctingPending && (
                <div className={styles.actions}>
                    <button
                        type="button"
                        className={styles.button}
                        onClick={onSetAside}
                        data-testid="thermometer-set-aside"
                    >
                        Awaiting answer
                    </button>
                </div>
            )}

            <div className={styles.footer}>
                <button
                    type="button"
                    className={styles.text}
                    onClick={
                        editing
                            ? onCancelEdit
                            : correctingPending
                                ? onCancelCorrection
                                : liveWalk
                                    ? onCancelWalk
                                    : onDiscard
                    }
                    data-testid={
                        editing
                            ? "thermometer-cancel-edit"
                            : correctingPending
                                ? "thermometer-cancel-correction"
                                : liveWalk
                                    ? "thermometer-cancel-walk"
                                    : "thermometer-discard-draft"
                    }
                >
                    {editing
                        ? "Cancel edit"
                        : correctingPending
                            ? "Cancel correction"
                            : liveWalk
                                ? "Cancel walk"
                                : "Discard draft"}
                </button>
            </div>
        </div>
    );
}
