import { useEffect, useRef, useState } from "react";

import type { CluePoint } from "../../utils/clues";
import type { LocationStatus } from "../../utils/pointPlacement";
import type { QuestionAnswer, QuestionPreview } from "../../utils/questionOutcome";
import type { ThermometerEndpoint } from "../../utils/questionForms";
import {
    DEFAULT_THERMOMETER_TARGET,
    THERMOMETER_PRESETS,
} from "../../utils/thermometerQuestion";
import { formatRemainingPercent } from "../RemainingAreaBadge/RemainingAreaBadge";
import { GuidedStep } from "../GuidedStep";
import FinalizeFlow from "../GuidedQuestion/FinalizeFlow";
import ActionIcon from "../GuidedQuestion/ActionIcon";
import {
    THERMOMETER_STEP_IDS,
    finishStepPrompt,
    guidedTrail,
    initialThermometerStep,
    isFinishStep,
    nextThermometerStepAfterDistance,
    nextThermometerStepAfterFinish,
    nextThermometerStepAfterStart,
    thermometerPlacementAutoAdvances,
    thermometerPrompt,
    thermometerStepLabels,
    type FinishStepId,
    type ThermometerStepId,
} from "../GuidedQuestion/steps";
import styles from "./panel.module.css";
import guided from "../GuidedQuestion/GuidedQuestion.module.css";

export type { ThermometerEndpoint };

export type ThermometerPanelProps = {
    handoff?: React.ReactNode;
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

/** Configure a guided Thermometer walk and preview Hotter or Colder. */
export default function ThermometerPanel({
    handoff,
    start,
    finish,
    target,
    onTargetChange,
    placing,
    onPlace,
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
    const [step, setStep] = useState<ThermometerStepId | FinishStepId>(() =>
        initialThermometerStep({ liveWalk, walkConfirmed })
    );
    const previousPlacing = useRef(placing);
    const previousStart = useRef(start);
    const previousFinish = useRef(finish);
    const previousLiveWalk = useRef(liveWalk);
    const targetError = target.trim() !== "" && targetMiles === null;
    const trail = guidedTrail(THERMOMETER_STEP_IDS, thermometerStepLabels(), step);
    const currentIndex = trail.current;
    const prompt = isFinishStep(step)
        ? finishStepPrompt(step)
        : thermometerPrompt(step, liveWalk);

    useEffect(() => {
        const oldPlacing = previousPlacing.current;
        const oldStart = previousStart.current;
        const oldFinish = previousFinish.current;
        previousPlacing.current = placing;
        previousStart.current = start;
        previousFinish.current = finish;
        if (oldPlacing === null || placing !== null) return;
        const next = isFinishStep(step)
            ? null
            : thermometerPlacementAutoAdvances({
                endpoint: oldPlacing,
                step,
                crosshairMode,
                endpointChanged: oldPlacing === "start"
                    ? start !== oldStart
                    : finish !== oldFinish,
                liveWalk,
            });
        if (next) setStep(next);
    }, [placing, start, finish, crosshairMode, liveWalk, step]);

    useEffect(() => {
        const wasLiveWalk = previousLiveWalk.current;
        previousLiveWalk.current = liveWalk;
        if (wasLiveWalk === liveWalk) return;
        if (liveWalk) {
            setStep((current) =>
                current === "finish" || current === "preview"
                    ? current
                    : walkConfirmed ? "preview" : "finish");
        } else {
            setStep((current) =>
                current === "finish" || current === "preview" || isFinishStep(current)
                    ? "distance"
                    : current);
        }
    }, [liveWalk, walkConfirmed]);

    function nextAfterDistance(): ThermometerStepId {
        return nextThermometerStepAfterDistance({
            liveWalk,
            walkConfirmed,
            editing: editing || correctingPending,
            hasStart: start !== null,
            hasFinish: finish !== null,
        });
    }
    function selectPreset(miles: number) {
        onTargetChange(String(miles));
        setStep(nextAfterDistance());
    }
    function continueDistance() {
        if (targetMiles === null) return;
        setStep(nextAfterDistance());
    }
    function confirmStart() {
        if (start !== null && placing === null) {
            setStep(nextThermometerStepAfterStart());
        }
    }
    function startWalk() {
        if (!canStartWalk) return;
        onStartWalk();
        setStep(nextThermometerStepAfterStart());
    }
    function confirmFinishLocation() {
        if (finish !== null && placing === null && error === null) {
            setStep(nextThermometerStepAfterFinish());
        }
    }
    function confirmWalkFinish() {
        if (!canConfirmFinish) return;
        onConfirmFinish();
        setStep(nextThermometerStepAfterFinish());
    }
    function adjustFinish() {
        if (!liveWalk) return;
        onAdjustFinish();
        setStep("finish");
    }

    let direction: string;
    if (placing) {
        direction = crosshairMode
            ? `Move the map under the crosshair, then confirm the ${endpointLabel(placing)}.`
            : `Click the map to place the ${endpointLabel(placing)}.`;
    } else if (editing) {
        direction = "Correct the recorded walk and target.";
    } else if (correctingPending) {
        direction = "Correct the awaiting walk.";
    } else if (liveWalk) {
        if (!finish) {
            direction = walkLocationHelp(walkLocationStatus);
        } else if (walkConfirmed) {
            direction = "Finish confirmed. Answer Hotter or Colder.";
        } else {
            direction = "Tracking your walk.";
        }
    } else if (step === "distance") {
        direction = "Choose a target distance in miles.";
    } else if (step === "start") {
        direction = locationHelp(locationStatus, start) ?? "Start pinned. Confirm to continue.";
    } else if (step === "finish") {
        direction = start
            ? "Start pinned. Place the finish on the map."
            : "Place the start first.";
    } else {
        direction = "Preview the map effect, then share or answer.";
    }

    const distanceText = distanceMiles === null
        ? "Place both endpoints to measure the walk."
        : targetMiles === null
            ? `${distanceMiles.toFixed(2)} mi between endpoints.`
            : `${distanceMiles.toFixed(2)} mi between endpoints · ${targetMiles} mi target${
                distanceMiles >= targetMiles ? " reached" : ""
            }.`;

    const cancelTestId = editing
        ? "thermometer-cancel-edit"
        : correctingPending
            ? "thermometer-cancel-correction"
            : liveWalk
                ? "thermometer-cancel-walk"
                : "thermometer-discard-draft";
    const cancelLabel = editing
        ? "Cancel edit"
        : correctingPending
            ? "Cancel correction"
            : liveWalk
                ? "Cancel walk"
                : "Discard draft";

    return (
        <div
            className={guided.root}
            data-testid="thermometer-panel"
            data-guided-step={step}
        >
            <GuidedStep
                branching={isFinishStep(step)}
                steps={trail.steps}
                current={currentIndex}
                onStep={(index) => {
                    const next = trail.stepAt(index);
                    if (next) setStep(next);
                }}
                prompt={prompt}
            />
            {step !== "distance" && step !== "preview" && !isFinishStep(step) && <>
                <p className={styles.direction} data-testid="thermometer-directions">
                    {direction}
                </p>

                <div className={guided.summary} data-testid="thermometer-endpoints">
                    <div className={guided.summaryRow} data-testid="thermometer-start-status">
                        <span>{liveWalk ? "Start · fixed" : "Start"}</span>
                        {start ? (
                            <span className={guided.coords}>{coords(start)}</span>
                        ) : <em>not pinned</em>}
                    </div>
                    {step !== "start" && <div className={guided.summaryRow} data-testid="thermometer-finish-status">
                        <span>Finish</span>
                        {finish ? (
                            <span className={guided.coords}>{coords(finish)}</span>
                        ) : (
                            <em>{liveWalk ? "waiting for location" : "not pinned"}</em>
                        )}
                        {liveWalk && finish && (
                            <em>{walkConfirmed ? "confirmed" : "not confirmed"}</em>
                        )}
                    </div>}
                </div>

                {distanceMiles !== null && <p
                    className={styles.hint}
                    data-testid="thermometer-distance"
                    aria-live="polite"
                >
                    {distanceText}
                </p>}

            </>}
            {liveWalk && (
                <div className={guided.summary} data-testid="thermometer-progress">
                    <div className={guided.summaryRow}>
                        <span>Live progress · straight line</span>
                        <strong>
                            {walkProgressMiles === null
                                ? "Waiting for your location…"
                                : `${walkProgressMiles.toFixed(2)} mi${
                                    targetMiles === null ? "" : ` of ${targetMiles} mi`
                                }`}
                        </strong>
                        {walkProgressFraction !== null && (
                            <span className={guided.coords}>
                                {Math.round(walkProgressFraction * 100)}% of the target
                            </span>
                        )}
                    </div>
                </div>
            )}
            {liveWalk && walkReachedTarget && !walkConfirmed && (
                <p
                    className={styles.hint}
                    role="status"
                    data-testid="thermometer-target-reached"
                >
                    Target reached.
                </p>
            )}
            {liveWalk && !walkConfirmed && (
                <p className={styles.hint} data-testid="thermometer-confirm-hint">
                    Confirm the finish to enable answers.
                </p>
            )}
            {liveWalk && walkConfirmed && (
                <div className={guided.liveActions}>
                    <button
                        type="button"
                        className={`${styles.button} ${guided.action}`}
                        onClick={adjustFinish}
                        data-testid="thermometer-adjust-finish"
                    >
                        <ActionIcon name="map" />
                        Adjust finish
                    </button>
                </div>
            )}
            {error && (
                <p className={styles.error} role="alert" data-testid="thermometer-error">
                    {error}
                </p>
            )}

            {step === "distance" && (
                <div className={guided.section}>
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
                                onClick={() => selectPreset(miles)}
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
                            onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                    event.preventDefault();
                                    continueDistance();
                                }
                            }}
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
                        data-testid={
                            targetError
                                ? "thermometer-target-error"
                                : "thermometer-target-hint"
                        }
                    >
                        {targetError
                            ? "Enter a positive number of miles."
                            : targetMiles === null
                                ? "Choose a preset or enter custom miles."
                                : `${targetMiles} mi target · preview on the map.`}
                    </p>
                    <div className={guided.actionRow}>
                        <button
                            type="button"
                            className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                            disabled={targetMiles === null}
                            onClick={continueDistance}
                            data-testid="thermometer-distance-continue"
                        >
                            <ActionIcon name="next" />
                            Continue
                        </button>
                    </div>
                </div>
            )}

            {step === "start" && (
                <div className={guided.section}>
                    {liveWalk ? (
                        <div className={guided.actionRow}>
                            <button
                                type="button"
                                className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                                onClick={() => setStep(nextThermometerStepAfterStart())}
                                data-testid="thermometer-continue-start"
                            >
                                <ActionIcon name="next" />
                                Continue
                            </button>
                        </div>
                    ) : (
                        <>
                            <div className={guided.actionRow}>
                                <button
                                    type="button"
                                    className={`${styles.button} ${guided.action} ${guided.fill}`}
                                    aria-pressed={placing === "start"}
                                    onClick={() =>
                                        onPlace(placing === "start" ? null : "start")}
                                    data-testid="thermometer-place-start"
                                >
                                    <ActionIcon name="map" />
                                    {placing === "start"
                                        ? "Picking…"
                                        : start
                                            ? "Re-pin start"
                                            : "Pick start"}
                                </button>
                                {placing === "start" && !crosshairMode && (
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
                            {start !== null && placing === null && (
                                <div className={guided.actionRow}>
                                    <button
                                        type="button"
                                        className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                                        onClick={confirmStart}
                                        data-testid="thermometer-confirm-start"
                                    >
                                        <ActionIcon name="check" />
                                        Confirm location
                                    </button>
                                </div>
                            )}
                            {!editing && (
                                <div className={guided.actionRow}>
                                    <button
                                        type="button"
                                        className={`${styles.button} ${guided.action}`}
                                        disabled={!canStartWalk}
                                        onClick={startWalk}
                                        data-testid="thermometer-start-walk"
                                    >
                                        <ActionIcon name="location" />
                                        Start live walk
                                    </button>
                                </div>
                            )}
                        </>
                    )}
                </div>
            )}

            {step === "finish" && (
                <div className={guided.section}>
                    {liveWalk ? (
                        walkConfirmed ? (
                            <div className={guided.actionRow}>
                                <button
                                    type="button"
                                    className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                                    onClick={() => setStep(nextThermometerStepAfterFinish())}
                                    data-testid="thermometer-continue-finish"
                                >
                                    <ActionIcon name="next" />
                                    Continue
                                </button>
                            </div>
                        ) : (
                            <>
                                <div className={guided.actionRow}>
                                    <button
                                        type="button"
                                        className={`${styles.button} ${guided.action} ${guided.fill}`}
                                        aria-pressed={placing === "finish"}
                                        onClick={() =>
                                            onPlace(placing === "finish" ? null : "finish")}
                                        data-testid="thermometer-place-finish"
                                    >
                                        <ActionIcon name="map" />
                                        {placing === "finish"
                                            ? "Picking…"
                                            : finish
                                                ? "Correct finish"
                                                : "Place finish"}
                                    </button>
                                    {placing === "finish" && !crosshairMode && (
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
                                <div className={guided.actionRow}>
                                    <button
                                        type="button"
                                        className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                                        disabled={!canConfirmFinish}
                                        onClick={confirmWalkFinish}
                                        data-testid="thermometer-confirm-finish"
                                    >
                                        <ActionIcon name="check" />
                                        Confirm finish
                                    </button>
                                </div>
                            </>
                        )
                    ) : (
                        <>
                            <div className={guided.actionRow}>
                                <button
                                    type="button"
                                    className={`${styles.button} ${guided.action} ${guided.fill}`}
                                    aria-pressed={placing === "finish"}
                                    onClick={() =>
                                        onPlace(placing === "finish" ? null : "finish")}
                                    data-testid="thermometer-place-finish"
                                >
                                    <ActionIcon name="map" />
                                    {placing === "finish"
                                        ? "Picking…"
                                        : finish
                                            ? "Re-pin finish"
                                            : "Pick finish"}
                                </button>
                                {placing === "finish" && !crosshairMode && (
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
                            {finish !== null && placing === null && (
                                <div className={guided.actionRow}>
                                    <button
                                        type="button"
                                        className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                                        disabled={error !== null}
                                        onClick={confirmFinishLocation}
                                        data-testid="thermometer-confirm-finish-location"
                                    >
                                        <ActionIcon name="check" />
                                        Confirm location
                                    </button>
                                </div>
                            )}
                        </>
                    )}
                </div>
            )}

            {step === "preview" && (
                <div className={guided.previewSection}>
                    <p className={guided.questionText}>
                        Is the Hider closer to the finish than the start?
                    </p>
                    {preview && (
                        <div
                            className={`${styles.outcomes} ${guided.outcomesCard}`}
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
                                            <span>{label}</span>
                                            <strong>{share}</strong>
                                        </button>
                                    );
                                })}
                            </div>
                            <p className={styles.hint} data-testid="thermometer-preview-note">
                                Tap an outcome to preview it.
                            </p>
                        </div>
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
                    {editing ? (
                        <div className={guided.actionRow}>
                            <button
                                type="button"
                                className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                                disabled={!canSaveEdits}
                                onClick={onSaveEdits}
                                data-testid="thermometer-save-edits"
                            >
                                <ActionIcon name="save" />
                                Save changes
                            </button>
                        </div>
                    ) : correctingPending ? (
                        <div className={guided.actionRow}>
                            <button
                                type="button"
                                className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                                disabled={!canAnswer}
                                onClick={onReplacePending}
                                data-testid="thermometer-replace-pending"
                            >
                                <ActionIcon name="answer" />
                                Replace question
                            </button>
                        </div>
                    ) : (
                        <div className={guided.actionRow}>
                            <button
                                type="button"
                                className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                                disabled={!canAnswer}
                                onClick={() => canAnswer && setStep("actions")}
                                data-testid="guided-preview-continue"
                            >
                                <ActionIcon name="next" />
                                Continue
                            </button>
                        </div>
                    )}
                </div>
            )}

            {!editing && !correctingPending && isFinishStep(step) && (
                <FinalizeFlow
                    step={step}
                    onStep={setStep}
                    handoff={handoff}
                    question="Is the Hider closer to the finish than the start?"
                    answer={previewAnswer}
                    options={{
                        keep: ["Hotter", "thermometer-save-hotter"],
                        exclude: ["Colder", "thermometer-save-colder"],
                    }}
                    preview={preview}
                    disabled={!canAnswer}
                    onAnswerChange={onPreviewAnswerChange}
                    onRecord={onAnswer}
                    saveLater={canAnswer
                        ? {
                            testId: "thermometer-set-aside",
                            disabled: false,
                            onClick: onSetAside,
                        }
                        : null}
                />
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
                    data-testid={cancelTestId}
                >
                    {cancelLabel}
                </button>
            </div>
        </div>
    );
}
