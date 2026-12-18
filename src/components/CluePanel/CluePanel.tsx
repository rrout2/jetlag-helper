import { useRef } from "react";
import { parseRadarRadius, type Clue, type CluePoint } from "../../utils/clues";
import {
    QUESTION_KIND_LABELS,
    clueTitle,
    operationLabel,
    replyLabel,
} from "../../utils/questionLabels";
import type { ClueHistoryEntry } from "../../utils/clueHistory";
import type { LocationStatus } from "../../utils/pointPlacement";
import type {
    QuestionAnswer,
    QuestionPreview,
} from "../../utils/questionOutcome";
import type { PendingQuestion } from "../../utils/pendingQuestions";
import { PendingList } from "../SeekerPanel/PendingPanel";
import { formatRemainingPercent } from "../RemainingAreaBadge/RemainingAreaBadge";
import styles from "../SeekerPanel/panel.module.css";

export type CluePanelProps = {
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
    const radius = parseRadarRadius(props.radarRadius);
    const radiusError = props.radarRadius.trim() !== "" && radius === null;
    const canSave = props.radarCenter !== null && !props.isPlacingRadar &&
        radius !== null && (props.editedRadar !== null || props.preview !== null);
    const selected = PRESETS.some(([preset]) => preset === radius) ? radius : null;

    function cancelPick() {
        if (props.isPlacingRadar) props.onRadarPlacementChange(false);
    }
    function useLocation() {
        if (!props.canUseLocation) return;
        cancelPick();
        props.onUseLocation();
    }
    function save(answer: Clue["answer"]) {
        if (canSave) props.onSaveRadar(answer);
    }

    return (
        <div data-testid="radar-form">
            <p className={styles.direction} data-testid="radar-directions">
                {props.correctingPending
                    ? props.isPlacingRadar
                        ? props.crosshairMode
                            ? "Move the map under the crosshair, then confirm."
                            : "Click the map to pin the corrected center."
                        : "Correct the awaiting question. The original stays open until you replace it."
                    : props.isPlacingRadar
                        ? props.crosshairMode
                            ? "Move the map under the crosshair, then confirm."
                            : "Click the map to pin the center."
                        : props.radarCenter ? "Center pinned. Check the radius before saving."
                            : "Pick a center on the map or use your location."}
            </p>
            <div className={styles.center} data-testid="radar-center-status">
                <span>Center</span>
                {props.radarCenter ? (
                    <span className={styles.coords}>
                        {coords(props.radarCenter)} <em>lat, lng</em>
                    </span>
                ) : <em>not pinned</em>}
            </div>
            <div className={styles.actions}>
                <button type="button" className={styles.button}
                    aria-pressed={props.isPlacingRadar}
                    onClick={() => props.onRadarPlacementChange(true)}
                    data-testid="radar-pick-map">
                    {props.isPlacingRadar ? "Pick on map…" : props.radarCenter ? "Re-pin" : "Pick on map"}
                </button>
                <button type="button" className={styles.button} disabled={!props.canUseLocation}
                    onClick={useLocation} data-testid="radar-use-location">
                    Use my location
                </button>
                {props.isPlacingRadar && props.crosshairMode && (
                    <button type="button" className={styles.button}
                        onClick={props.onConfirmCrosshair}
                        data-testid="radar-confirm-crosshair">Confirm center</button>
                )}
                {props.isPlacingRadar && (
                    <button type="button" className={styles.text} onClick={cancelPick}
                        data-testid="radar-cancel-pick">Cancel pick</button>
                )}
            </div>
            <p className={styles.hint} aria-live="polite"
                data-testid="radar-location-status"
                data-status={props.locationStatus}>
                {locationText(props.locationStatus, props.radarCenter !== null)}
            </p>
            {!props.isPlacingRadar && (
                <>
                    <span className={styles.label}>Radius · miles</span>
                    <div className={styles.presets} role="group" aria-label="Radius presets"
                        data-testid="radar-radius-presets">
                        {PRESETS.map(([value, label]) => (
                            <button key={value} type="button" className={selected === value ? styles.selected : undefined}
                                aria-pressed={selected === value}
                                aria-label={`${value} ${value === 1 ? "mile" : "miles"}`}
                                onClick={() => props.onRadarRadiusChange(String(value))}
                                data-testid="radar-radius-preset" data-preset-miles={value}>
                                {label}
                            </button>
                        ))}
                        <button type="button" data-testid="radar-radius-custom"
                            onClick={() => { customRadius.current?.focus(); customRadius.current?.select(); }}>
                            Custom
                        </button>
                    </div>
                    <div className={styles.custom}>
                        <label htmlFor="clue-radar-radius">Custom</label>
                        <input id="clue-radar-radius" ref={customRadius} type="number" min="0" step="any"
                            inputMode="decimal" value={props.radarRadius}
                            aria-invalid={radiusError || undefined}
                            onChange={(event) => props.onRadarRadiusChange(event.target.value)}
                            data-testid="radar-radius" />
                        <span aria-hidden>mi</span>
                        {props.radarRadius !== "" && (
                            <button type="button" className={styles.text}
                                onClick={() => props.onRadarRadiusChange("")}
                                data-testid="radar-clear-radius">Clear</button>
                        )}
                    </div>
                    <p className={radiusError ? styles.error : styles.hint} aria-live="polite"
                        data-testid={radiusError ? "radar-radius-error" : "radar-radius-hint"}>
                        {radiusError ? "Enter a positive number of miles."
                            : radius === null ? "Choose a preset or enter custom miles."
                                : props.radarCenter === null ? "Pin a center."
                                    : `${radius} mi · preview on map.`}
                    </p>
                    {props.preview && (
                        <div className={styles.outcomes} role="group"
                            aria-label="Preview each answer without recording it"
                            data-testid="radar-outcomes">
                            <span className={styles.label}>Preview · share of current area</span>
                            <div className={styles.outcomeButtons}>
                                {([["keep", "Inside"], ["exclude", "Outside"]] as const).map(([answer, label]) => {
                                    const outcome = props.preview![answer];
                                    const share = outcome.fractionOfCurrent === null
                                        ? "—"
                                        : `${formatRemainingPercent(outcome.fractionOfCurrent)} remains`;
                                    return (
                                        <button key={answer} type="button"
                                            className={styles.outcomeButton}
                                            aria-pressed={props.previewAnswer === answer}
                                            onClick={() => props.onPreviewAnswerChange(answer)}
                                            data-testid={`radar-preview-${answer}`}>
                                            <span>{label} preview</span>
                                            <strong>{share}</strong>
                                        </button>
                                    );
                                })}
                            </div>
                            <p className={styles.hint} data-testid="radar-preview-note">
                                Showing where the hider could be for this answer. No clue is
                                recorded until you answer.
                            </p>
                        </div>
                    )}
                    {props.editedRadar ? (
                        <div className={styles.answers}>
                            <button type="button" disabled={!canSave}
                                onClick={() => props.editedRadar && save(props.editedRadar.answer)}
                                data-testid="radar-save-edits">Save changes</button>
                        </div>
                    ) : props.correctingPending ? (
                        <>
                            {props.replaceError && (
                                <p className={styles.error} role="alert"
                                    data-testid="radar-replace-error">
                                    {props.replaceError}
                                </p>
                            )}
                            <div className={styles.answers}>
                                <button type="button" disabled={!canSave}
                                    onClick={() => canSave && props.onReplacePending?.()}
                                    data-testid="radar-replace-pending">
                                    <span aria-hidden="true">Replace</span>
                                    <strong>Replace question</strong>
                                </button>
                            </div>
                        </>
                    ) : (
                        <>
                            <div className={styles.setAside}>
                                <button type="button" className={styles.button} disabled={!canSave}
                                    onClick={() => canSave && props.onSetAsideRadar()}
                                    data-testid="radar-save-pending">
                                    Awaiting answer
                                </button>
                                <span className={styles.hint}>
                                    Set the question aside and record the reply later.
                                </span>
                            </div>
                            <div className={styles.answers} role="group" aria-label="Record the hider's answer">
                                {([["keep", "Yes, inside"], ["exclude", "No, outside"]] as const).map(([answer, label]) => (
                                    <button key={answer} type="button" disabled={!canSave} onClick={() => save(answer)}
                                        data-testid={`radar-save-${answer === "keep" ? "inside" : "outside"}`}>
                                        <span>Answer</span><strong>{label}</strong>
                                    </button>
                                ))}
                            </div>
                        </>
                    )}
                </>
            )}
            <div className={styles.footer}>
                {props.editedRadar ? (
                    <button type="button" className={styles.text} onClick={props.onCancelEdit}
                        data-testid="radar-cancel">Cancel edit</button>
                ) : props.correctingPending ? (
                    <button type="button" className={styles.text}
                        onClick={props.onCancelCorrection}
                        data-testid="radar-cancel-correction">Cancel correction</button>
                ) : (
                    <button type="button" className={styles.text} onClick={props.onDiscardDraft}
                        data-testid="radar-discard-draft">Discard draft</button>
                )}
            </div>
        </div>
    );
}

function ClueLog(props: CluePanelProps) {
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
                return (
                    <li key={clue.id} className={clue.enabled ? styles.row : `${styles.row} ${styles.rowOff}`}
                        data-clue-id={clue.id} data-clue-kind={clue.kind}
                        data-enabled={clue.enabled ? "true" : "false"}
                        data-conflicting={conflicting || undefined} data-testid="clue-row">
                        <div className={styles.rowTop}>
                            <span className={styles.kind}>{QUESTION_KIND_LABELS[clue.kind]}</span>
                            <span className={styles.name} data-testid="clue-label">{name}</span>
                            <button type="button" className={styles.answerToggle} title="Reverse answer"
                                aria-label={`Answer: ${answer}. Reverse to ${answerText(clue, next)}.`}
                                onClick={() => props.onUpdateClue({ ...clue, answer: next })}
                                data-testid="clue-answer-toggle">
                                {answer} <span aria-hidden>↺</span>
                            </button>
                        </div>
                        <div className={styles.rowSummary}>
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
                            <button type="button" className={styles.expand}
                                aria-expanded={expanded} aria-controls={detailsId}
                                onClick={() => props.onInspectClue(expanded ? null : clue.id)}
                                data-testid="clue-expand">
                                {expanded ? "Hide details" : "Details"}
                            </button>
                        </div>
                        {entry.conflictCause && (
                            <p className={styles.error} data-testid="clue-conflict-cause">
                                No area remains after this clue.
                            </p>
                        )}
                        {conflicting && !entry.conflictCause && (
                            <p className={styles.error} data-testid="clue-also-conflicts">
                                Also conflicts with the other answers.
                            </p>
                        )}
                        {expanded && (
                            <div className={styles.clueDetails} id={detailsId}
                                data-testid="clue-details">
                                <p>
                                    <strong>{name}</strong> · {QUESTION_KIND_LABELS[clue.kind]} · {questionDetail(clue)}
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
                            </div>
                        )}
                        <div className={styles.tools}>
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
                        <div className={styles.rowMeta}>
                            <button type="button" className={styles.text}
                                onClick={() => props.onEditClue(clue)}
                                aria-label={`Edit ${name}`}
                                data-testid="clue-edit">
                                {clue.kind === "radar" ? (
                                    <span data-testid="clue-edit-center">Edit center</span>
                                ) : "Edit question"}
                            </button>
                        </div>
                        {clue.kind !== "radar" && clue.location && (
                            <div className={styles.rowMeta}>
                                <span>{clue.location.label}</span>
                                <span className={styles.coords}>{coords(clue.location.point)}</span>
                            </div>
                        )}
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
