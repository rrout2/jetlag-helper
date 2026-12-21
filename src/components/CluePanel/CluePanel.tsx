import { useEffect, useRef, useState } from "react";
import { parseRadarRadius, type Clue, type CluePoint } from "../../utils/clues";
import {
    QUESTION_KIND_LABELS,
    clueTitle,
    operationLabel,
    replyLabel,
} from "../../utils/questionLabels";
import type { ClueHistoryEntry } from "../../utils/clueHistory";
import { useNarrowViewport, type LocationStatus } from "../../utils/pointPlacement";
import type {
    QuestionAnswer,
    QuestionPreview,
} from "../../utils/questionOutcome";
import type { PendingQuestion } from "../../utils/pendingQuestions";
import { PendingList } from "../SeekerPanel/PendingPanel";
import { GuidedStep } from "../GuidedStep";
import FinalizeFlow from "../GuidedQuestion/FinalizeFlow";
import ActionIcon from "../GuidedQuestion/ActionIcon";
import {
    RADAR_STEP_IDS,
    finishStepPrompt,
    guidedTrail,
    initialRadarStep,
    isFinishStep,
    nextRadarStepAfterOrigin,
    nextRadarStepAfterRadius,
    radarPrompt,
    radarStepLabels,
    type FinishStepId,
    type RadarStepId,
} from "../GuidedQuestion/steps";
import { formatRemainingPercent } from "../RemainingAreaBadge/RemainingAreaBadge";
import styles from "../SeekerPanel/panel.module.css";
import guided from "../GuidedQuestion/GuidedQuestion.module.css";
import clueStyles from "./ClueLog.module.css";

export type CluePanelProps = {
    handoff?: React.ReactNode;
    view: "radar" | "clues";
    clues: readonly Clue[];
    /** Answered clues newest first, with their chronological impact. */
    history: readonly ClueHistoryEntry[];
    inspectedClueId: string | null;
    onInspectClue: (id: string | null) => void;
    pending: readonly PendingQuestion[];
    onOpenPending: (id: string) => void;
    onDiscardPending: (id: string) => void;
    conflictClueId: string | null;
    /** Enabled clues whose correction restores a possible area. */
    conflictingClueIds: readonly string[];
    /** Undo the answer that produced the current result, when it is still recent. */
    onUndoLastAnswer?: () => void;
    radarCenter: CluePoint | null;
    radarRadius: string;
    onRadarRadiusChange: (value: string) => void;
    canUseLocation: boolean;
    onUseLocation: () => void;
    onRadarPlacementChange: (placing: boolean) => void;
    onClose: () => void;
    onSaveRadar: (answer: Clue["answer"]) => void;
    onSetAsideRadar: () => void;
    onDiscardDraft: () => void;
    /** Correct an awaiting question; the original stays open until replaced. */
    correctingPending?: boolean;
    replaceError?: string | null;
    onReplacePending?: () => void;
    onCancelCorrection?: () => void;
    /** Leave an edit without changing the recorded clue. */
    onCancelEdit: () => void;
    editedRadar: RadarClue | null;
    /** Open the shared editor for any question that has an editable configuration. */
    onEditClue: (clue: Clue) => void;
    onUpdateClue: (clue: Clue) => void;
    onRemoveClue: (id: string) => void;
    isPlacingRadar: boolean;
    locationStatus: LocationStatus;
    crosshairMode: boolean;
    onConfirmCrosshair: () => void;
    /** Both answers measured against the current possible area, or null. */
    preview: QuestionPreview | null;
    previewAnswer: QuestionAnswer;
    onPreviewAnswerChange: (answer: QuestionAnswer) => void;
};

function locationText(status: LocationStatus, hasCenter: boolean): string {
    switch (status) {
        case "locating":
            return "Finding your location…";
        case "denied":
            return "Location access is off. Pick the center on the map.";
        case "unavailable":
            return "Location is unavailable. Pick the center on the map.";
        default:
            return hasCenter ? "Center set." : "Pick a center on the map or use your location.";
    }
}

type RadarClue = Extract<Clue, { kind: "radar" }>;

const PRESETS = [[0.25, "¼"], [0.5, "½"], [1, "1"], [3, "3"], [5, "5"],
    [10, "10"], [25, "25"], [50, "50"], [100, "100"]] as const;

function coords(point: CluePoint): string {
    return `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`;
}
function clueName(clue: Clue, index: number): string {
    return clueTitle(clue, index);
}
function answerText(clue: Clue, answer = clue.answer): string {
    return operationLabel(clue.kind, answer);
}

/** The hider's words, as opposed to the geometric operation behind them. */
function replyText(clue: Clue): string {
    return replyLabel(clue.kind, clue.answer);
}

function answeredTime(clue: Clue): { iso: string; label: string } | null {
    if (!clue.answeredAt) return null;
    const date = new Date(clue.answeredAt);
    if (Number.isNaN(date.getTime())) return null;
    return {
        iso: date.toISOString(),
        label: date.toLocaleString(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
        }),
    };
}

function questionDetail(clue: Clue): string {
    if (clue.kind === "radar") {
        return `${clue.radiusMiles} mi · ${coords(clue.center)} lat, lng`;
    }
    return clue.location
        ? `${clue.location.label} · ${coords(clue.location.point)} lat, lng`
        : "Saved region";
}

function impactText(entry: ClueHistoryEntry): string {
    if (!entry.clue.enabled) return "No effect";
    if (entry.conflictCause) return "No area left";
    if (entry.eliminatedFraction === null) return "Impact unavailable";
    return `${formatRemainingPercent(entry.eliminatedFraction)} eliminated`;
}

function remainingText(entry: ClueHistoryEntry): string {
    if (entry.remainingFraction === null) return "Remaining area unknown";
    if (entry.remainingFraction === 0) return "No area remaining";
    return `${formatRemainingPercent(entry.remainingFraction)} remaining`;
}

function RadiusEdit({ clue, name, onUpdateClue }: {
    clue: RadarClue; name: string; onUpdateClue: (clue: Clue) => void;
}) {
    return (
        <label className={styles.radiusEdit}>
            Radius
            <input key={clue.id} className={styles.radiusInput} type="number"
                min="0" step="any" defaultValue={clue.radiusMiles}
                aria-label={`Radius in miles for ${name}`} data-testid="clue-radius"
                onChange={(event) => {
                    const next = parseRadarRadius(event.currentTarget.value);
                    if (next !== null && next !== clue.radiusMiles)
                        onUpdateClue({ ...clue, radiusMiles: next });
                }}
                onBlur={(event) => {
                    if (parseRadarRadius(event.currentTarget.value) === null)
                        event.currentTarget.value = String(clue.radiusMiles);
                }}
                onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
            />
            mi
        </label>
    );
}

function RadarForm(props: CluePanelProps) {
    const customRadius = useRef<HTMLInputElement>(null);
    // Correcting an awaiting question starts at its radius like a new question.
    // Editing a recorded center starts on Origin so its preserved center can be
    // confirmed or explicitly re-pinned right away.
    const [step, setStep] = useState<RadarStepId | FinishStepId>(() =>
        initialRadarStep({ editing: props.editedRadar !== null })
    );
    const previousPlacing = useRef(props.isPlacingRadar);
    const previousCenter = useRef(props.radarCenter);
    const radius = parseRadarRadius(props.radarRadius);
    const radiusError = props.radarRadius.trim() !== "" && radius === null;
    const editing = props.editedRadar !== null;
    const correcting = props.correctingPending === true;
    const canSave = props.radarCenter !== null && !props.isPlacingRadar &&
        radius !== null && (editing || props.preview !== null);
    const selected = PRESETS.some(([preset]) => preset === radius) ? radius : null;
    const trail = guidedTrail(RADAR_STEP_IDS, radarStepLabels(), step);
    const currentIndex = trail.current;
    const prompt = isFinishStep(step) ? finishStepPrompt(step) : radarPrompt(step);

    useEffect(() => {
        const wasPlacing = previousPlacing.current;
        const oldCenter = previousCenter.current;
        previousPlacing.current = props.isPlacingRadar;
        previousCenter.current = props.radarCenter;
        if (wasPlacing && !props.isPlacingRadar) {
            if (
                props.crosshairMode &&
                props.radarCenter !== null &&
                props.radarCenter !== oldCenter
            ) {
                setStep((current) =>
                    current === "origin" ? nextRadarStepAfterOrigin() : current);
            }
            return;
        }
    }, [
        props.isPlacingRadar,
        props.crosshairMode,
        props.radarCenter,
        props.editedRadar,
        props.correctingPending,
    ]);

    function cancelPick() {
        if (props.isPlacingRadar) props.onRadarPlacementChange(false);
    }
    function useLocation() {
        if (!props.canUseLocation) return;
        cancelPick();
        props.onUseLocation();
    }
    function confirmCenter() {
        if (props.radarCenter !== null && !props.isPlacingRadar) {
            setStep(nextRadarStepAfterOrigin());
        }
    }
    function selectPreset(value: number) {
        if (props.isPlacingRadar) return;
        props.onRadarRadiusChange(String(value));
        setStep(nextRadarStepAfterRadius());
    }
    function continueRadius() {
        if (
            radius !== null &&
            !props.isPlacingRadar
        ) {
            setStep(nextRadarStepAfterRadius());
        }
    }
    function save(answer: Clue["answer"]) {
        if (canSave) props.onSaveRadar(answer);
    }

    let direction: string;
    if (props.isPlacingRadar) {
        direction = props.crosshairMode
            ? "Move the map under the crosshair, then confirm."
            : editing || correcting
                ? "Click the map to pin the corrected center."
                : "Click the map to pin the center.";
    } else if (step === "origin") {
        if (correcting) {
            direction = "Correct the awaiting question. Confirm or re-pin its center.";
        } else if (editing) {
            direction = "Confirm or re-pin the recorded center.";
        } else if (props.radarCenter !== null) {
            direction = "Center pinned. Confirm location to continue.";
        } else {
            direction = "Pick a center on the map or use your location.";
        }
    } else {
        direction = "";
    }

    const previewQuestion = radius === null
        ? "Complete the radius first."
        : `Is the Hider within ${radius} mi of the center?`;

    return (
        <div
            className={guided.root}
            data-testid="radar-form"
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
            {step === "origin" && <>
                <p className={styles.direction} data-testid="radar-directions">
                    {direction}
                </p>
                <div className={guided.summary} data-testid="radar-center-status">
                    <div className={guided.summaryRow}>
                        <span>Center</span>
                        {props.radarCenter ? (
                            <span className={guided.coords}>
                                {coords(props.radarCenter)} <em>lat, lng</em>
                            </span>
                        ) : <em>not pinned</em>}
                    </div>
                </div>
                <p
                    className={styles.hint}
                    aria-live="polite"
                    data-testid="radar-location-status"
                    data-status={props.locationStatus}
                >
                    {locationText(props.locationStatus, props.radarCenter !== null)}
                </p>

            </>}
            {step === "origin" && (
                <div className={guided.section}>
                    <div className={guided.actionRow}>
                        <button
                            type="button"
                            className={`${styles.button} ${guided.action} ${guided.fill}`}
                            aria-pressed={props.isPlacingRadar}
                            onClick={() => props.onRadarPlacementChange(true)}
                            data-testid="radar-pick-map"
                        >
                            <ActionIcon name="map" />
                            {props.isPlacingRadar
                                ? "Picking…"
                                : props.radarCenter
                                    ? "Re-pin"
                                    : "Pick on map"}
                        </button>
                        <button
                            type="button"
                            className={`${styles.button} ${guided.action} ${guided.fill}`}
                            disabled={!props.canUseLocation}
                            onClick={useLocation}
                            data-testid="radar-use-location"
                        >
                            <ActionIcon name="location" />
                            Use location
                        </button>
                    </div>
                    {props.isPlacingRadar && !props.crosshairMode && (
                        <div className={guided.actionRow}>
                            <button
                                type="button"
                                className={styles.text}
                                onClick={cancelPick}
                                data-testid="radar-cancel-pick"
                            >
                                Cancel pick
                            </button>
                        </div>
                    )}
                    {props.radarCenter !== null && !props.isPlacingRadar && (
                        <div className={guided.actionRow}>
                            <button
                                type="button"
                                className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                                onClick={confirmCenter}
                                data-testid="radar-confirm-center"
                            >
                                <ActionIcon name="check" />
                                Confirm location
                            </button>
                        </div>
                    )}
                </div>
            )}

            {step === "radius" && (
                <div className={guided.section}>
                    <span className={styles.label}>Radius · miles</span>
                    <div
                        className={styles.presets}
                        role="group"
                        aria-label="Radius presets"
                        data-testid="radar-radius-presets"
                    >
                        {PRESETS.map(([value, label]) => (
                            <button
                                key={value}
                                type="button"
                                className={selected === value ? styles.selected : undefined}
                                aria-pressed={selected === value}
                                aria-label={`${value} ${value === 1 ? "mile" : "miles"}`}
                                onClick={() => selectPreset(value)}
                                data-testid="radar-radius-preset"
                                data-preset-miles={value}
                            >
                                {label}
                            </button>
                        ))}
                        <button
                            type="button"
                            data-testid="radar-radius-custom"
                            onClick={() => {
                                customRadius.current?.focus();
                                customRadius.current?.select();
                            }}
                        >
                            Custom
                        </button>
                    </div>
                    <div className={styles.custom}>
                        <label htmlFor="clue-radar-radius">Custom</label>
                        <input
                            id="clue-radar-radius"
                            ref={customRadius}
                            type="number"
                            min="0"
                            step="any"
                            inputMode="decimal"
                            value={props.radarRadius}
                            aria-invalid={radiusError || undefined}
                            onChange={(event) => props.onRadarRadiusChange(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                    event.preventDefault();
                                    continueRadius();
                                }
                            }}
                            data-testid="radar-radius"
                        />
                        <span aria-hidden>mi</span>
                        {props.radarRadius !== "" && (
                            <button
                                type="button"
                                className={styles.text}
                                onClick={() => props.onRadarRadiusChange("")}
                                data-testid="radar-clear-radius"
                            >
                                Clear
                            </button>
                        )}
                    </div>
                    {radiusError && <p className={styles.error} role="alert" data-testid="radar-radius-error">
                        Enter a positive distance.
                    </p>}
                    <div className={guided.actionRow}>
                        <button
                            type="button"
                            className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                            disabled={
                                radius === null ||
                                props.isPlacingRadar
                            }
                            onClick={continueRadius}
                            data-testid="radar-radius-continue"
                        >
                            <ActionIcon name="next" />
                            Continue
                        </button>
                    </div>
                </div>
            )}

            {step === "preview" && (
                <div className={guided.previewSection}>
                    <p className={guided.questionText}>{previewQuestion}</p>
                    {props.preview && (
                        <div
                            className={styles.outcomes}
                            role="group"
                            aria-label="Preview each answer without recording it"
                            data-testid="radar-outcomes"
                        >
                            <span className={styles.label}>Preview · share of current area</span>
                            <div className={styles.outcomeButtons}>
                                {([["keep", "Inside"], ["exclude", "Outside"]] as const).map(([answer, label]) => {
                                    const outcome = props.preview![answer];
                                    const share = outcome.fractionOfCurrent === null
                                        ? "—"
                                        : `${formatRemainingPercent(outcome.fractionOfCurrent)} remains`;
                                    return (
                                        <button
                                            key={answer}
                                            type="button"
                                            className={styles.outcomeButton}
                                            aria-pressed={props.previewAnswer === answer}
                                            onClick={() => props.onPreviewAnswerChange(answer)}
                                            data-testid={`radar-preview-${answer}`}
                                        >
                                            <span>{label}</span>
                                            <strong>{share}</strong>
                                        </button>
                                    );
                                })}
                            </div>
                            <p className={styles.hint} data-testid="radar-preview-note">
                                Tap an outcome to preview it.
                            </p>
                        </div>
                    )}
                    {editing ? (
                        <div className={guided.actionRow}>
                            <button
                                type="button"
                                className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                                disabled={!canSave}
                                onClick={() =>
                                    props.editedRadar && save(props.editedRadar.answer)}
                                data-testid="radar-save-edits"
                            >
                                <ActionIcon name="save" />
                                Save changes
                            </button>
                        </div>
                    ) : correcting ? (
                        <>
                            {props.replaceError && (
                                <p
                                    className={styles.error}
                                    role="alert"
                                    data-testid="radar-replace-error"
                                >
                                    {props.replaceError}
                                </p>
                            )}
                            <div className={guided.actionRow}>
                                <button
                                    type="button"
                                    className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                                    disabled={!canSave}
                                    onClick={() => canSave && props.onReplacePending?.()}
                                    data-testid="radar-replace-pending"
                                >
                                    <ActionIcon name="answer" />
                                    Replace question
                                </button>
                            </div>
                        </>
                    ) : (
                        <div className={guided.actionRow}>
                            <button
                                type="button"
                                className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                                disabled={!canSave}
                                onClick={() => canSave && setStep("actions")}
                                data-testid="guided-preview-continue"
                            >
                                <ActionIcon name="next" />
                                Continue
                            </button>
                        </div>
                    )}
                </div>
            )}

            {!editing && !correcting && isFinishStep(step) && (
                <FinalizeFlow
                    step={step}
                    onStep={setStep}
                    handoff={props.handoff}
                    question={previewQuestion}
                    answer={props.previewAnswer}
                    options={{
                        keep: ["Inside", "radar-save-inside"],
                        exclude: ["Outside", "radar-save-outside"],
                    }}
                    preview={props.preview}
                    disabled={!canSave}
                    onAnswerChange={props.onPreviewAnswerChange}
                    onRecord={save}
                    saveLater={{
                        testId: "radar-save-pending",
                        disabled: !canSave,
                        onClick: () => canSave && props.onSetAsideRadar(),
                    }}
                />
            )}

            <div className={styles.footer}>
                {editing ? (
                    <button
                        type="button"
                        className={styles.text}
                        onClick={props.onCancelEdit}
                        data-testid="radar-cancel"
                    >
                        Cancel edit
                    </button>
                ) : correcting ? (
                    <button
                        type="button"
                        className={styles.text}
                        onClick={props.onCancelCorrection}
                        data-testid="radar-cancel-correction"
                    >
                        Cancel correction
                    </button>
                ) : (
                    <button
                        type="button"
                        className={styles.text}
                        onClick={props.onDiscardDraft}
                        data-testid="radar-discard-draft"
                    >
                        Discard draft
                    </button>
                )}
            </div>
        </div>
    );
}

function ClueLog(props: CluePanelProps) {
    const narrow = useNarrowViewport();
    const pending = (
        <PendingList
            pending={props.pending}
            activeId={null}
            onOpen={props.onOpenPending}
            onDiscard={props.onDiscardPending}
        />
    );

    if (props.history.length === 0 && props.clues.length === 0) {
        return (
            <>
                {pending}
                <p className={styles.empty} data-testid="clue-empty">
                    {props.pending.length > 0
                        ? "No answered clues yet. Answers appear here."
                        : "No clues yet. Questions answered from the map appear here."}
                </p>
            </>
        );
    }

    const cause = props.conflictClueId === null
        ? null
        : props.history.find(({ clue }) => clue.id === props.conflictClueId) ?? null;
    const otherConflicts = props.conflictingClueIds
        .filter((id) => id !== props.conflictClueId)
        .map((id) => props.history.find(({ clue }) => clue.id === id))
        .filter((entry): entry is ClueHistoryEntry => Boolean(entry));

    return (
        <>
            {pending}
            {props.conflictClueId !== null && (
                <div className={styles.conflict} role="alert" data-testid="clue-conflict">
                    <strong>No possible area remains.</strong>{" "}
                    {cause
                        ? `Answer ${cause.order} (${clueName(cause.clue, cause.order - 1)}) was the first to leave nothing possible.`
                        : "The recorded answers leave nothing possible."}
                    {otherConflicts.length > 0 && (
                        <> {otherConflicts.length === 1
                            ? "One other clue also conflicts."
                            : `${otherConflicts.length} other clues also conflict.`}</>
                    )}{" "}
                    Review, disable or correct a conflicting clue to restore the area.
                    {props.onUndoLastAnswer && (
                        <div className={styles.conflictActions}>
                            <button
                                type="button"
                                className={styles.conflictAction}
                                onClick={props.onUndoLastAnswer}
                                data-testid="clue-conflict-undo"
                            >
                                Undo last answer
                            </button>
                        </div>
                    )}
                </div>
            )}
            <ul className={styles.list} data-testid="clue-list">
            {props.history.map((entry) => {
                const { clue } = entry;
                const name = clueName(clue, entry.order - 1);
                const answer = answerText(clue);
                const next = clue.answer === "keep" ? "exclude" : "keep";
                const time = answeredTime(clue);
                const expanded = clue.id === props.inspectedClueId;
                const conflicting = props.conflictingClueIds.includes(clue.id);
                const detailsId = `clue-details-${clue.id}`;
                // Secondary actions stay one tap away inside Details on phones.
                // Wider layouts keep them directly visible for fast correction.
                const secondary = (
                    <div className={clueStyles.secondary} data-testid="clue-actions">
                        <div className={`${styles.tools} ${clueStyles.tools}`}>
                            {clue.kind === "radar" && (
                                <RadiusEdit clue={clue} name={name} onUpdateClue={props.onUpdateClue} />
                            )}
                            <button type="button" role="switch" className={styles.switch}
                                aria-checked={clue.enabled}
                                aria-label={`${clue.enabled ? "Disable" : "Enable"} ${name}`}
                                onClick={() => props.onUpdateClue({ ...clue, enabled: !clue.enabled })}
                                data-testid="clue-enabled">
                                {clue.enabled ? "On" : "Off"}
                            </button>
                            <button type="button" className={styles.text}
                                onClick={() => props.onRemoveClue(clue.id)}
                                aria-label={`Remove ${name}`} data-testid="clue-remove">
                                Remove
                            </button>
                        </div>
                        <div className={`${styles.rowMeta} ${clueStyles.meta}`}>
                            <button type="button" className={styles.text}
                                onClick={() => props.onEditClue(clue)}
                                aria-label={`Edit ${name}`}
                                data-testid="clue-edit">
                                {clue.kind === "radar" ? (
                                    <span data-testid="clue-edit-center">Edit center</span>
                                ) : "Edit question"}
                            </button>
                        </div>
                    </div>
                );
                return (
                    <li key={clue.id} className={clue.enabled
                        ? `${styles.row} ${clueStyles.row}`
                        : `${styles.row} ${styles.rowOff} ${clueStyles.row}`}
                        data-clue-id={clue.id} data-clue-kind={clue.kind}
                        data-enabled={clue.enabled ? "true" : "false"}
                        data-conflicting={conflicting || undefined} data-testid="clue-row">
                        <div className={`${styles.rowTop} ${clueStyles.top}`}>
                            <span className={`${styles.kind} ${clueStyles.kind}`}>{QUESTION_KIND_LABELS[clue.kind]}</span>
                            <span className={styles.name} data-testid="clue-label">{name}</span>
                            <button type="button" className={styles.answerToggle} title="Reverse answer"
                                aria-label={`Answer: ${answer}. Reverse to ${answerText(clue, next)}.`}
                                onClick={() => props.onUpdateClue({ ...clue, answer: next })}
                                data-testid="clue-answer-toggle">
                                {answer} <span aria-hidden>↺</span>
                            </button>
                        </div>
                        <div className={`${styles.rowSummary} ${clueStyles.summary}`}>
                            {time ? (
                                <time data-testid="clue-time" dateTime={time.iso}>
                                    {time.label}
                                </time>
                            ) : (
                                <span data-testid="clue-time">Time unknown</span>
                            )}
                            <span className={styles.impact} data-testid="clue-impact">
                                {impactText(entry)}
                            </span>
                            <span className={clueStyles.state} data-testid="clue-state"
                                data-state={clue.enabled ? "enabled" : "disabled"}>
                                {clue.enabled ? "Enabled" : "Disabled"}
                            </span>
                            <button type="button" className={styles.expand}
                                aria-expanded={expanded} aria-controls={detailsId}
                                onClick={() => props.onInspectClue(expanded ? null : clue.id)}
                                data-testid="clue-expand">
                                {expanded ? "Hide details" : "Details"}
                            </button>
                        </div>
                        {entry.conflictCause && (
                            <p className={`${styles.error} ${clueStyles.conflictCause}`} data-testid="clue-conflict-cause">
                                No area remains after this clue.
                            </p>
                        )}
                        {conflicting && !entry.conflictCause && (
                            <p className={`${styles.error} ${clueStyles.conflictCause}`} data-testid="clue-also-conflicts">
                                Also conflicts with the other answers.
                            </p>
                        )}
                        {expanded && (
                            <div className={`${styles.clueDetails} ${clueStyles.details}`} id={detailsId}
                                data-testid="clue-details">
                                <p data-testid="clue-question-detail">
                                    {questionDetail(clue)}
                                </p>
                                <p>
                                    Reply <strong data-testid="clue-reply">{replyText(clue)}</strong>
                                    {" · "}
                                    <span data-testid="clue-remaining-after">
                                        {remainingText(entry)}
                                    </span>
                                </p>
                                <p className={styles.hint}>
                                    Answer {entry.order} of {props.history.length} in answer order.
                                    The impact uses the area possible before this answer.
                                </p>
                                {narrow && secondary}
                            </div>
                        )}
                        {!narrow && secondary}
                    </li>
                );
            })}
            </ul>
        </>
    );
}

/** Content for the Radar and Clues surfaces; SeekerPanel supplies the shell. */
export default function CluePanel(props: CluePanelProps) {
    return props.view === "radar" ? <RadarForm {...props} /> : <ClueLog {...props} />;
}
