import { useRef } from "react";

import type { CluePoint } from "../../utils/clues";
import type { LocationStatus } from "../../utils/pointPlacement";
import type { QuestionAnswer, QuestionPreview } from "../../utils/questionOutcome";
import {
    DEFAULT_THERMOMETER_TARGET,
    THERMOMETER_PRESETS,
} from "../../utils/thermometerQuestion";
import { formatRemainingPercent } from "../RemainingAreaBadge/RemainingAreaBadge";
import styles from "./panel.module.css";

export type ThermometerEndpoint = "start" | "finish";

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
    canAnswer: boolean;
    onAnswer: (answer: QuestionAnswer) => void;
    onDiscard: () => void;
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
    canAnswer,
    onAnswer,
    onDiscard,
}: ThermometerPanelProps) {
    const customTarget = useRef<HTMLInputElement>(null);
    const targetError = target.trim() !== "" && targetMiles === null;

    const direction = placing
        ? crosshairMode
            ? `Move the map under the crosshair, then confirm the ${endpointLabel(placing)}.`
            : `Click the map to place the ${endpointLabel(placing)}.`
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
                <span>Start</span>
                {start ? (
                    <span className={styles.coords}>{coords(start)}</span>
                ) : (
                    <em>not pinned</em>
                )}
            </div>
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

            <div className={styles.center} data-testid="thermometer-finish-status">
                <span>Finish</span>
                {finish ? (
                    <span className={styles.coords}>{coords(finish)}</span>
                ) : (
                    <em>not pinned</em>
                )}
            </div>
            <div className={styles.actions}>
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

            <p className={styles.hint} data-testid="thermometer-distance" aria-live="polite">
                {distanceMiles === null
                    ? "Place both endpoints to measure the walk."
                    : targetMiles === null
                        ? `${distanceMiles.toFixed(2)} mi between endpoints.`
                        : `${distanceMiles.toFixed(2)} mi between endpoints · ${targetMiles} mi target${
                            distanceMiles >= targetMiles ? " reached" : ""
                        }.`}
            </p>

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

            <div
                className={styles.answers}
                role="group"
                aria-label="Record the hider's answer"
            >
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
            </div>

            <div className={styles.footer}>
                <button
                    type="button"
                    className={styles.text}
                    onClick={onDiscard}
                    data-testid="thermometer-discard-draft"
                >
                    Discard draft
                </button>
            </div>
        </div>
    );
}
