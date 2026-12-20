import { useEffect, useRef, useState } from "react";
import { MapStatus, type MapStatusType } from "../../consts/mapLayers";
import type { Clue } from "../../utils/clues";
import { formatMiles, type MatchingCandidate } from "../../utils/landmarkMatching";
import type { LocationStatus } from "../../utils/pointPlacement";
import type { QuestionAnswer, QuestionPreview } from "../../utils/questionOutcome";
import { formatRemainingPercent } from "../RemainingAreaBadge/RemainingAreaBadge";
import { GuidedStep } from "../GuidedStep";
import FinalizeFlow from "../GuidedQuestion/FinalizeFlow";
import ActionIcon from "../GuidedQuestion/ActionIcon";
import {
    MATCHING_STEP_IDS,
    finishStepPrompt,
    guidedTrail,
    initialMatchingStep,
    isFinishStep,
    matchingPrompt,
    matchingSelectionAutoAdvances,
    matchingStepLabels,
    nextMatchingStepAfterCategory,
    nextMatchingStepAfterSelection,
    type FinishStepId,
    type MatchingStepId,
} from "../GuidedQuestion/steps";
import MatchingCategorySearch from "./MatchingCategorySearch";
import styles from "./panel.module.css";
import guided from "../GuidedQuestion/GuidedQuestion.module.css";

export type MatchingPanelProps = {
    handoff?: React.ReactNode;
    category: MapStatusType | null;
    onCategoryChange: (value: MapStatusType) => void;
    /** The nearest landmark, or the one the seeker overrode. */
    selection: MatchingCandidate | null;
    /** The point the nearest landmark is measured from. */
    anchor: { longitude: number; latitude: number } | null;
    isOverridden: boolean;
    onUseNearest: () => void;
    locationStatus: LocationStatus;
    isPlacing: boolean;
    onPlacementChange: (placing: boolean) => void;
    crosshairMode: boolean;
    onConfirmCrosshair: () => void;
    /** Both answers measured against the current possible area, or null. */
    preview: QuestionPreview | null;
    previewAnswer: QuestionAnswer;
    onPreviewAnswerChange: (answer: QuestionAnswer) => void;
    onSave: (answer: Clue["answer"]) => void;
    onSetAside: () => void;
    /** Leave the question without recording it. */
    onDiscardDraft: () => void;
    /** Correct an awaiting question; the original stays open until replaced. */
    correctingPending?: boolean;
    replaceError?: string | null;
    onReplacePending?: () => void;
    onCancelCorrection?: () => void;
    /** The panel is correcting a recorded clue rather than a draft. */
    editing: boolean;
    canSaveEdits: boolean;
    onSaveEdits: () => void;
    onCancelEdit: () => void;
};

function locationText(
    status: LocationStatus,
    hasAnchor: boolean,
    hasSelection: boolean,
    hasCategory: boolean,
    isDistrict: boolean
): string {
    if (hasSelection) {
        return isDistrict
            ? "District highlighted. Tap the answer the hider gave."
            : "Region highlighted. Tap the answer the hider gave.";
    }
    switch (status) {
        case "locating":
            return "Finding your location…";
        case "denied":
            return isDistrict
                ? "Location access is off. Pick a point on the map to find its district."
                : "Location access is off. Pick a point on the map or a landmark.";
        case "unavailable":
            return isDistrict
                ? "Location is unavailable. Pick a point on the map to find its district."
                : "Location is unavailable. Pick a point on the map or a landmark.";
        default:
            if (!hasAnchor) {
                return isDistrict
                    ? "Pick a point on the map to find its district."
                    : "Pick a point on the map, or tap a landmark.";
            }
            if (!hasCategory) {
                return "Map point set.";
            }
            return isDistrict
                ? "No district contains this point. Move the point to correct it."
                : "Pick a point on the map, or tap a landmark.";
    }
}

/**
 * Ask → Matching. One decision per guided step: category, map selection, then
 * the preview and explicit answer, awaiting or share actions.
 */
export default function MatchingPanel({
    handoff,
    category,
    onCategoryChange,
    selection,
    anchor,
    isOverridden,
    onUseNearest,
    locationStatus,
    isPlacing,
    onPlacementChange,
    crosshairMode,
    preview,
    previewAnswer,
    onPreviewAnswerChange,
    onSave,
    onSetAside,
    onDiscardDraft,
    correctingPending = false,
    replaceError = null,
    onReplacePending,
    onCancelCorrection,
    editing,
    canSaveEdits,
    onSaveEdits,
    onCancelEdit,
}: MatchingPanelProps) {
    const [step, setStep] = useState<MatchingStepId | FinishStepId>(
        initialMatchingStep
    );
    const previousPlacing = useRef(isPlacing);
    const previousAnchor = useRef(anchor);
    const previousCategory = useRef(category);
    const previousSelection = useRef(selection?.sourceKey ?? null);
    const distance = formatMiles(selection?.distanceMiles ?? null);
    const isDistrict = category === MapStatus.SUPERVISOR_DISTRICTS;
    const canSave = selection !== null && !isPlacing && preview !== null;
    const trail = guidedTrail(MATCHING_STEP_IDS, matchingStepLabels(isDistrict), step);
    const currentIndex = trail.current;
    const prompt = isFinishStep(step)
        ? finishStepPrompt(step)
        : matchingPrompt(step, isDistrict);

    useEffect(() => {
        const wasPlacing = previousPlacing.current;
        const oldAnchor = previousAnchor.current;
        const oldCategory = previousCategory.current;
        const oldSelection = previousSelection.current;
        const selectionKey = selection?.sourceKey ?? null;
        previousPlacing.current = isPlacing;
        previousAnchor.current = anchor;
        previousCategory.current = category;
        previousSelection.current = selectionKey;

        const advances = !isFinishStep(step) && matchingSelectionAutoAdvances({
            step,
            wasPlacing,
            isPlacing,
            crosshairMode,
            anchorChanged: anchor !== oldAnchor,
            categoryChanged: category !== oldCategory,
            selectionChanged: selectionKey !== oldSelection,
            hasSelection: selection !== null,
        });
        if (advances) setStep(nextMatchingStepAfterSelection());
    }, [step, isPlacing, crosshairMode, anchor, category, selection]);

    function chooseCategory(value: MapStatusType) {
        onCategoryChange(value);
        setStep(nextMatchingStepAfterCategory());
    }
    function confirmSelection() {
        if (selection !== null && !isPlacing) {
            setStep(nextMatchingStepAfterSelection());
        }
    }

    let direction: string;
    if (editing) {
        direction = "Correct the recorded question.";
    } else if (correctingPending) {
        direction = "Correct the awaiting question.";
    } else if (isDistrict) {
        direction = "Use the district that contains your point.";
    } else {
        direction = "Confirm the nearest landmark.";
    }

    const previewQuestion = selection === null
        ? "Complete the landmark selection first."
        : isDistrict
            ? `Is the Hider in ${selection.label}?`
            : `Is the Hider in the same landmark region as ${selection.label}?`;

    const mapDirection = isPlacing
        ? crosshairMode
            ? "Move the map under the crosshair, then confirm."
            : "Click the map to place the search point."
        : isDistrict
            ? "Tap a district to change it."
            : "Tap a landmark to change it.";

    return (
        <div
            className={guided.root}
            data-testid="matching-panel"
            data-guided-step={step}
            data-category={category ?? ""}
            data-district={isDistrict ? "true" : "false"}
            data-selection={selection?.sourceKey ?? ""}
            data-anchor={anchor ? `${anchor.longitude},${anchor.latitude}` : ""}
            data-overridden={isOverridden ? "true" : "false"}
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
            {step === "selection" && <>
                <p className={styles.direction} data-testid="matching-directions">
                    {direction}
                </p>
                <p
                    className={styles.hint}
                    aria-live="polite"
                    data-testid="matching-location-status"
                    data-status={locationStatus}
                >
                    {locationText(
                        locationStatus,
                        anchor !== null,
                        selection !== null,
                        category !== null,
                        isDistrict
                    )}
                </p>

                {category !== null && (
                    <div className={guided.summary} data-testid="matching-selection">
                        <div className={guided.summaryRow}>
                            <span>{isDistrict ? "Containing district" : "Nearest landmark"}</span>
                            {selection ? (
                                <strong
                                    className={guided.summaryValue}
                                    data-testid="matching-selection-name"
                                >
                                    {selection.label}
                                </strong>
                            ) : (
                                <em data-testid="matching-no-selection">
                                    {isDistrict
                                        ? "No district contains this point."
                                        : "No landmark to propose yet."}
                                </em>
                            )}
                        </div>
                        {selection && (
                            isDistrict ? (
                                <span
                                    className={guided.coords}
                                    data-testid="matching-selection-basis"
                                >
                                    Uses the containing district boundary
                                </span>
                            ) : (
                                <span
                                    className={guided.coords}
                                    data-testid="matching-selection-distance"
                                >
                                    {distance ?? "Distance unknown"}
                                </span>
                            )
                        )}
                    </div>
                )}

            </>}
            {step === "category" && (
                <div className={guided.section}>
                    <MatchingCategorySearch
                        values={category === null ? [] : [category]}
                        onToggle={chooseCategory}
                    />
                </div>
            )}

            {step === "selection" && (
                <div className={guided.section}>
                    <div className={guided.actionRow}>
                        <button
                            type="button"
                            className={`${styles.button} ${guided.action} ${guided.fill}`}
                            aria-pressed={isPlacing}
                            onClick={() => onPlacementChange(true)}
                            data-testid="matching-pick-map"
                        >
                            <ActionIcon name="map" />
                            {isPlacing
                                ? "Picking…"
                                : anchor
                                    ? "Move point"
                                    : "Pick on map"}
                        </button>
                        {isPlacing && !crosshairMode && (
                            <button
                                type="button"
                                className={styles.text}
                                onClick={() => onPlacementChange(false)}
                                data-testid="matching-cancel-pick"
                            >
                                Cancel pick
                            </button>
                        )}
                        {isOverridden && !isPlacing && (
                            <button
                                type="button"
                                className={`${styles.button} ${guided.action}`}
                                onClick={onUseNearest}
                                data-testid="matching-use-nearest"
                            >
                                <ActionIcon name="target" />
                                Use nearest
                            </button>
                        )}
                    </div>
                    <p
                        className={styles.direction}
                        data-testid="matching-map-direction"
                    >
                        {mapDirection}
                    </p>
                    {selection !== null && !isPlacing && (
                        <div className={guided.actionRow}>
                            <button
                                type="button"
                                className={`${styles.button} ${guided.action} ${guided.primary} ${guided.fill}`}
                                onClick={confirmSelection}
                                data-testid="matching-confirm-selection"
                            >
                                <ActionIcon name="check" />
                                {isDistrict ? "Confirm district" : "Confirm landmark"}
                            </button>
                        </div>
                    )}
                </div>
            )}

            {step === "preview" && (
                <div className={guided.previewSection}>
                    <p className={guided.questionText}>{previewQuestion}</p>
                    {preview && selection && (
                        <div
                            className={styles.outcomes}
                            role="group"
                            aria-label="Preview each answer without recording it"
                            data-testid="matching-outcomes"
                        >
                            <span className={styles.label}>
                                Preview · share of current area
                            </span>
                            <div className={styles.outcomeButtons}>
                                {([
                                    ["keep", "Same"],
                                    ["exclude", "Different"],
                                ] as const).map(([answer, label]) => {
                                    const outcome = preview[answer];
                                    const share =
                                        outcome.fractionOfCurrent === null
                                            ? "—"
                                            : `${formatRemainingPercent(
                                                  outcome.fractionOfCurrent
                                              )} remains`;
                                    return (
                                        <button
                                            key={answer}
                                            type="button"
                                            className={styles.outcomeButton}
                                            aria-pressed={previewAnswer === answer}
                                            onClick={() => onPreviewAnswerChange(answer)}
                                            data-testid={`matching-preview-${answer}`}
                                        >
                                            <span>{label}</span>
                                            <strong>{share}</strong>
                                        </button>
                                    );
                                })}
                            </div>
                            <p className={styles.hint} data-testid="matching-preview-note">
                                Tap an outcome to preview it.
                            </p>
                        </div>
                    )}
                    {correctingPending && replaceError && (
                        <p
                            className={styles.error}
                            role="alert"
                            data-testid="matching-replace-error"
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
                                data-testid="matching-save-edits"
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
                                disabled={!canSave}
                                onClick={onReplacePending}
                                data-testid="matching-replace-pending"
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

            {!editing && !correctingPending && isFinishStep(step) && (
                <FinalizeFlow
                    step={step}
                    onStep={setStep}
                    handoff={handoff}
                    question={previewQuestion}
                    answer={previewAnswer}
                    options={{
                        keep: ["Same", "matching-save-keep"],
                        exclude: ["Different", "matching-save-exclude"],
                    }}
                    preview={preview}
                    disabled={!canSave}
                    onAnswerChange={onPreviewAnswerChange}
                    onRecord={onSave}
                    saveLater={{
                        testId: "matching-save-pending",
                        disabled: !canSave,
                        onClick: onSetAside,
                    }}
                />
            )}

            <div className={styles.footer}>
                <button
                    type="button"
                    className={styles.cancelDraft}
                    onClick={
                        editing
                            ? onCancelEdit
                            : correctingPending
                                ? onCancelCorrection
                                : onDiscardDraft
                    }
                    data-testid={
                        editing
                            ? "matching-cancel-edit"
                            : correctingPending
                                ? "matching-cancel-correction"
                                : "matching-discard-draft"
                    }
                >
                    {editing
                        ? "Cancel edit"
                        : correctingPending
                            ? "Cancel correction"
                            : "Discard draft"}
                </button>
            </div>
        </div>
    );
}
