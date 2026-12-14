import { MapStatus, type MapStatusType } from "../../consts/mapLayers";
import type { Clue } from "../../utils/clues";
import { formatMiles, type MatchingCandidate } from "../../utils/landmarkMatching";
import type { LocationStatus } from "../../utils/pointPlacement";
import type { QuestionAnswer, QuestionPreview } from "../../utils/questionOutcome";
import { formatRemainingPercent } from "../RemainingAreaBadge/RemainingAreaBadge";
import LandmarkCategoryPicker from "./LandmarkCategoryPicker";
import styles from "./panel.module.css";

export type MatchingPanelProps = {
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
                return "Choose a category to propose a region.";
            }
            return isDistrict
                ? "No district contains this point. Move the point to correct it."
                : "Pick a point on the map, or tap a landmark.";
    }
}

/**
 * Ask → Matching. The seeker searches a category, verifies the proposed
 * landmark and its region, previews both replies, then records the reply.
 */
export default function MatchingPanel({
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
    onConfirmCrosshair,
    preview,
    previewAnswer,
    onPreviewAnswerChange,
    onSave,
    onSetAside,
    onDiscardDraft,
    editing,
    canSaveEdits,
    onSaveEdits,
    onCancelEdit,
}: MatchingPanelProps) {
    const distance = formatMiles(selection?.distanceMiles ?? null);
    const isDistrict = category === MapStatus.SUPERVISOR_DISTRICTS;
    const canSave = selection !== null && !isPlacing && preview !== null;

    return (
        <div
            data-testid="matching-panel"
            data-category={category ?? ""}
            data-district={isDistrict ? "true" : "false"}
            data-selection={selection?.sourceKey ?? ""}
            data-anchor={anchor ? `${anchor.longitude},${anchor.latitude}` : ""}
            data-overridden={isOverridden ? "true" : "false"}
        >
            <p className={styles.direction} data-testid="matching-directions">
                {editing
                    ? "Correct the recorded question. Save keeps its place in history; cancel leaves it unchanged."
                    : isDistrict
                        ? "Search a category. The district containing your point is the question."
                        : "Search a category. The nearest landmark’s region is the question."}
            </p>
            <LandmarkCategoryPicker
                values={category === null ? [] : [category]}
                onToggle={onCategoryChange}
                testId="matching-category"
            />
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
            {category === null ? (
                <p className={styles.hint}>Search for the category on your card.</p>
            ) : (
                <>
                    <div className={styles.center} data-testid="matching-selection">
                        <span>{isDistrict ? "Containing district" : "Nearest landmark"}</span>
                        {selection ? (
                            <>
                                <strong data-testid="matching-selection-name">
                                    {selection.label}
                                </strong>
                                {isDistrict ? (
                                    <span
                                        className={styles.coords}
                                        data-testid="matching-selection-basis"
                                    >
                                        Uses the containing district boundary
                                    </span>
                                ) : (
                                    <span
                                        className={styles.coords}
                                        data-testid="matching-selection-distance"
                                    >
                                        {distance ?? "Distance unknown"}
                                    </span>
                                )}
                            </>
                        ) : (
                            <em data-testid="matching-no-selection">
                                {isDistrict
                                    ? "No district contains this point."
                                    : "No landmark to propose yet."}
                            </em>
                        )}
                    </div>
                    <div className={styles.actions}>
                        <button
                            type="button"
                            className={styles.button}
                            aria-pressed={isPlacing}
                            onClick={() => onPlacementChange(true)}
                            data-testid="matching-pick-map"
                        >
                            {isPlacing
                                ? "Pick on map…"
                                : anchor
                                    ? "Move search point"
                                    : "Pick on map"}
                        </button>
                        {isPlacing && crosshairMode && (
                            <button
                                type="button"
                                className={styles.button}
                                onClick={onConfirmCrosshair}
                                data-testid="matching-confirm-crosshair"
                            >
                                Confirm point
                            </button>
                        )}
                        {isPlacing && (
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
                                className={styles.text}
                                onClick={onUseNearest}
                                data-testid="matching-use-nearest"
                            >
                                Use nearest
                            </button>
                        )}
                    </div>
                    <p
                        className={styles.direction}
                        data-testid="matching-map-direction"
                    >
                        {isPlacing
                            ? crosshairMode
                                ? "Move the map under the crosshair, then confirm."
                                : "Click the map to place the search point."
                            : isDistrict
                                ? "Tap another district on the map to choose it directly."
                                : "Tap another landmark on the map to override the proposal."}
                    </p>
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
                                            <span>{label} preview</span>
                                            <strong>{share}</strong>
                                        </button>
                                    );
                                })}
                            </div>
                            <p className={styles.hint} data-testid="matching-preview-note">
                                Showing where the hider could be for this answer. No clue is
                                recorded until you answer.
                            </p>
                        </div>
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
                                data-testid="matching-save-edits"
                            >
                                <span>Save</span>
                                <strong>changes</strong>
                            </button>
                        ) : ([
                            ["keep", "Yes, same"],
                            ["exclude", "No, different"],
                        ] as const).map(([answer, label]) => (
                            <button
                                key={answer}
                                type="button"
                                disabled={!canSave}
                                onClick={() => onSave(answer)}
                                data-testid={`matching-save-${answer}`}
                            >
                                <span>Answer</span>
                                <strong>{label}</strong>
                            </button>
                        ))}
                    </div>
                    {!editing && (
                        <div className={styles.setAside}>
                            <button
                                type="button"
                                className={styles.button}
                                disabled={!canSave}
                                onClick={onSetAside}
                                data-testid="matching-save-pending"
                            >
                                Awaiting answer
                            </button>
                            <span className={styles.hint}>
                                Set the question aside and record the reply later.
                            </span>
                        </div>
                    )}
                </>
            )}
            <div className={styles.footer}>
                <button
                    type="button"
                    className={styles.text}
                    onClick={editing ? onCancelEdit : onDiscardDraft}
                    data-testid={editing ? "matching-cancel-edit" : "matching-discard-draft"}
                >
                    {editing ? "Cancel edit" : "Discard draft"}
                </button>
            </div>
        </div>
    );
}
