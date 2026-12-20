import type { CluePoint } from "../../utils/clues";
import type { HiderPlacementSource } from "../../utils/hiderPlacement";
import type { HiderAnswerState } from "../../utils/hiderAnswer";
import {
    hiderAnswerLabel,
    hiderAnswerOptions,
    type HiderAssistance,
} from "../../utils/hiderAssistance";
import type { LocationStatus } from "../../utils/pointPlacement";
import type { QuestionAnswer } from "../../utils/questionOutcome";
import type { ConfirmedAnswer, FinalizedQuestion } from "../../utils/shareLinks";
import {
    buildAnswerMessage,
    describeQuestion,
} from "../../utils/shareMessages";
import type { MapStyleId } from "../../utils/mapStyles";
import panelStyles from "../SeekerPanel/panel.module.css";
import TextHandoff from "../TextHandoff/TextHandoff";
import type { HiderStep } from "./hiderQuestionUi";
import HiderIcon from "./HiderIcon";
import styles from "./Hider.module.css";
import {
    basemapLabel,
    formatClueCoordinates,
    hiderPinStatus,
    isQuestionCoordinateLine,
} from "./hiderQuestionText";

export type HiderQuestionPanelProps = {
    finalized: FinalizedQuestion;
    assistance: HiderAssistance;
    answerState: HiderAnswerState;
    approval: ConfirmedAnswer | null;
    /** True only when the suggestion actually changed after this answer was confirmed. */
    suggestionChanged: boolean;
    hiderLocation: CluePoint | null;
    candidate: CluePoint | null;
    candidateSource: HiderPlacementSource | null;
    isPlacing: boolean;
    locationStatus: LocationStatus;
    crosshairMode: boolean;
    /** The phone placement bar replaces the location body while true. */
    placementActive: boolean;
    screen: HiderStep;
    onStartPlacement: () => void;
    onConfirmPlacement: () => void;
    onCancelPlacement: () => void;
    onAdjustPlacement: () => void;
    onClearLocation: () => void;
    onAnswerManually: () => void;
    onChangeAnswer: () => void;
    onSelectAnswer: (answer: QuestionAnswer) => void;
    onConfirmAnswer: () => void;
    mapStyle: MapStyleId;
    onToggleMapStyle: () => void;
};

function SuggestionChangedNotice({ visible }: { visible: boolean }) {
    if (!visible) return null;
    return (
        <p
            className={panelStyles.hint}
            role="status"
            data-testid="hider-suggestion-changed"
        >
            Suggestion changed · answer unchanged.
        </p>
    );
}

function PrivateNote() {
    return (
        <p className={styles.privateNote}>
            Private · stays on this device and never enters the reply.
        </p>
    );
}

/** Technical question details stay collapsed behind one disclosure. */
export function QuestionDetails({
    finalized,
}: Pick<HiderQuestionPanelProps, "finalized">) {
    const description = describeQuestion(finalized.question);
    const question = finalized.question;
    return (
        <details className={styles.details} data-testid="hider-question-details">
            <summary className={styles.detailsSummary}>Question details</summary>
            <div className={styles.detailsBody}>
                {description.lines.map((line) => (
                    <p
                        key={line}
                        className={
                            isQuestionCoordinateLine(line)
                                ? `${styles.detailLine} ${styles.coordLine}`
                                : styles.detailLine
                        }
                        data-testid="hider-question-line"
                    >
                        {line}
                    </p>
                ))}
                {question.kind === "radar" && (
                    <div className={styles.factRow}>
                        <span className={styles.factLabel}>Asked radius</span>
                        <span
                            className={styles.factValue}
                            data-testid="hider-radar-radius"
                        >
                            {question.radiusMiles} {question.radiusMiles === 1 ? "mile" : "miles"}
                        </span>
                    </div>
                )}
                {question.kind === "matching" && (
                    <div className={styles.factRow}>
                        <span className={styles.factLabel}>Selected {question.selection.type}</span>
                        <span
                            className={styles.factValue}
                            data-testid="hider-matching-selection"
                        >
                            {question.selection.name}
                        </span>
                    </div>
                )}
                {question.kind === "thermometer" && (
                    <p className={styles.detailLine} data-testid="hider-thermometer-divider-note">
                        Geographic equal-distance divider shown on the map.
                    </p>
                )}
            </div>
        </details>
    );
}

export function PinSection({
    hiderLocation,
    candidate,
    candidateSource,
    isPlacing,
    locationStatus,
    crosshairMode,
    onStartPlacement,
    onConfirmPlacement,
    onCancelPlacement,
    onAdjustPlacement,
    onClearLocation,
    onAnswerManually,
}: Pick<
    HiderQuestionPanelProps,
    | "hiderLocation"
    | "candidate"
    | "candidateSource"
    | "isPlacing"
    | "locationStatus"
    | "crosshairMode"
    | "onStartPlacement"
    | "onConfirmPlacement"
    | "onCancelPlacement"
    | "onAdjustPlacement"
    | "onClearLocation"
    | "onAnswerManually"
>) {
    const status = hiderPinStatus(
        hiderLocation,
        candidate,
        candidateSource,
        isPlacing,
        locationStatus
    );
    const offerManual = hiderLocation === null;
    const manualButton = offerManual ? (
        <button
            type="button"
            className={`${panelStyles.button} ${styles.actionButton}`}
            onClick={onAnswerManually}
            data-testid="hider-answer-manually"
        >
            <HiderIcon name="edit" />
            Answer manually
        </button>
    ) : null;
    return (
        <section className={styles.section} data-testid="hider-pin-section">
            <div
                className={styles.pinStatus}
                data-testid="hider-pin-status"
                data-pin-state={status.state}
                aria-live="polite"
            >
                <span className={styles.pinStateLabel}>{status.title}</span>
                {status.detail && (
                    <span className={styles.pinSource}>{status.detail}</span>
                )}
            </div>
            {isPlacing ? (
                <div className={styles.pinActions}>
                    <button
                        type="button"
                        className={`${panelStyles.button} ${styles.actionButton}`}
                        disabled={candidate === null}
                        onClick={onConfirmPlacement}
                        data-testid="hider-confirm-pin"
                    >
                        <HiderIcon name="check" />
                        Confirm pin
                    </button>
                    {crosshairMode && candidate !== null && (
                        <button
                            type="button"
                            className={`${panelStyles.button} ${styles.actionButton}`}
                            onClick={onAdjustPlacement}
                            data-testid="hider-adjust-pin"
                        >
                            <HiderIcon name="edit" />
                            Adjust
                        </button>
                    )}
                    <button
                        type="button"
                        className={`${panelStyles.text} ${styles.actionButton}`}
                        onClick={onCancelPlacement}
                        data-testid="hider-cancel-pin"
                    >
                        <HiderIcon name="close" />
                        Cancel
                    </button>
                    {manualButton}
                </div>
            ) : hiderLocation ? (
                <div className={styles.pinActions}>
                    <button
                        type="button"
                        className={`${panelStyles.button} ${styles.actionButton}`}
                        onClick={onStartPlacement}
                        data-testid="hider-correct-pin"
                    >
                        <HiderIcon name="edit" />
                        Change pin
                    </button>
                    <button
                        type="button"
                        className={`${panelStyles.text} ${styles.actionButton}`}
                        onClick={onClearLocation}
                        data-testid="hider-clear-pin"
                    >
                        <HiderIcon name="close" />
                        Clear pin
                    </button>
                </div>
            ) : (
                <div className={styles.pinActions}>
                    <button
                        type="button"
                        className={`${panelStyles.button} ${styles.actionButton}`}
                        onClick={onStartPlacement}
                        data-testid="hider-set-pin"
                    >
                        <HiderIcon name="pin" />
                        Set location
                    </button>
                    {manualButton}
                </div>
            )}
            <details className={styles.details} data-testid="hider-location-details">
                <summary className={styles.detailsSummary}>
                    {status.point ? "Pin details" : "Privacy"}
                </summary>
                <div className={styles.detailsBody}>
                    {status.point && (
                        <span className={styles.coordLine} data-testid="hider-pin-coords">
                            {formatClueCoordinates(status.point)}
                        </span>
                    )}
                    <PrivateNote />
                </div>
            </details>
        </section>
    );
}

/** Compact private-pin row on the answer screen; details stay collapsed. */
export function LocationSummary({
    hiderLocation,
    onStartPlacement,
    onClearLocation,
}: Pick<
    HiderQuestionPanelProps,
    "hiderLocation" | "onStartPlacement" | "onClearLocation"
>) {
    return (
        <div className={styles.locationSummary} data-testid="hider-location-summary">
            <div
                className={styles.pinStatus}
                data-testid="hider-pin-status"
                data-pin-state={hiderLocation ? "confirmed" : "none"}
                aria-live="polite"
            >
                <span className={styles.pinStateLabel}>
                    <HiderIcon name="pin" />
                    {hiderLocation ? "Private pin set" : "No pin · answer manually"}
                </span>
            </div>
            <div className={styles.summaryActions}>
                {hiderLocation ? (
                    <>
                        <button
                            type="button"
                            className={`${panelStyles.button} ${styles.actionButton}`}
                            onClick={onStartPlacement}
                            aria-label="Change location"
                            data-testid="hider-correct-pin"
                        >
                            <HiderIcon name="edit" />
                            Change
                        </button>
                        <button
                            type="button"
                            className={`${panelStyles.text} ${styles.actionButton}`}
                            onClick={onClearLocation}
                            data-testid="hider-clear-pin"
                        >
                            <HiderIcon name="close" />
                            Clear
                        </button>
                    </>
                ) : (
                    <button
                        type="button"
                        className={`${panelStyles.button} ${styles.actionButton}`}
                        onClick={onStartPlacement}
                        data-testid="hider-set-pin"
                    >
                        <HiderIcon name="pin" />
                        Set location
                    </button>
                )}
            </div>
            {hiderLocation && (
                <details className={styles.details} data-testid="hider-location-details">
                    <summary className={styles.detailsSummary}>Pin details</summary>
                    <div className={styles.detailsBody}>
                        <span className={styles.coordLine} data-testid="hider-pin-coords">
                            {formatClueCoordinates(hiderLocation)}
                        </span>
                        <PrivateNote />
                    </div>
                </details>
            )}
        </div>
    );
}

export function AnswerSection({
    finalized,
    assistance,
    answerState,
    approval,
    suggestionChanged,
    onSelectAnswer,
}: Pick<
    HiderQuestionPanelProps,
    | "finalized"
    | "assistance"
    | "answerState"
    | "approval"
    | "suggestionChanged"
    | "onSelectAnswer"
>) {
    const kind = finalized.question.kind;
    const options = hiderAnswerOptions(kind);
    const suggestedLabel = assistance.suggestion === null
        ? null
        : hiderAnswerLabel(kind, assistance.suggestion);
    const showDetails = assistance.kind === "matching" ||
        assistance.explanation !== null;
    return (
        <section className={styles.section} data-testid="hider-answer-section">
            <div
                className={styles.assistance}
                data-testid="hider-assistance"
                data-suggestion={assistance.suggestion ?? "none"}
            >
                {assistance.suggestion === null && (
                    <p className={styles.suggestion} data-testid="hider-suggestion">
                        No suggestion available
                    </p>
                )}
                <div
                    className={styles.answerOptions}
                    role="group"
                    aria-label="Choose an answer"
                >
                    {options.map((option) => {
                        const selected = answerState.selected === option.answer;
                        const confirmed = approval?.answer === option.answer;
                        const suggested = assistance.suggestion === option.answer;
                        return (
                            <button
                                key={option.answer}
                                type="button"
                                className={`${panelStyles.button} ${styles.answerOption}`}
                                aria-pressed={selected}
                                onClick={() => onSelectAnswer(option.answer)}
                                data-testid={`hider-answer-${option.answer}`}
                                data-selected={selected ? "true" : "false"}
                                data-suggested={suggested ? "true" : "false"}
                                data-confirmed={confirmed ? "true" : "false"}
                            >
                                <span className={styles.optionLabel}>
                                    <HiderIcon name={option.answer === "keep" ? "check" : "close"} />
                                    <strong>{option.label}</strong>
                                </span>
                                {suggested && suggestedLabel && (
                                    <span
                                        className={styles.suggestedInline}
                                        data-testid="hider-suggestion"
                                    >
                                        Suggested answer: {suggestedLabel}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            </div>
            <SuggestionChangedNotice visible={suggestionChanged} />
            {showDetails && (
                <details className={styles.details} data-testid="hider-assistance-details">
                    <summary className={styles.detailsSummary}>Details</summary>
                    <div className={styles.detailsBody}>
                        {assistance.kind === "matching" && (
                            <div className={styles.matchDetails}>
                                <div className={styles.factRow}>
                                    <span className={styles.factLabel}>Seeker selected</span>
                                    <span
                                        className={styles.factValue}
                                        data-testid="hider-matching-selection-name"
                                    >
                                        {assistance.assistance.label}
                                    </span>
                                </div>
                                {assistance.assistance.hiderMatch && (
                                    <div className={styles.factRow}>
                                        <span className={styles.factLabel}>Your nearest match</span>
                                        <span
                                            className={styles.factValue}
                                            data-testid="hider-matching-match"
                                        >
                                            {assistance.assistance.hiderMatch.label}
                                        </span>
                                    </div>
                                )}
                            </div>
                        )}
                        {assistance.explanation && (
                            <p
                                className={panelStyles.hint}
                                data-testid="hider-assistance-explanation"
                            >
                                {assistance.explanation}
                            </p>
                        )}
                        <p className={panelStyles.hint}>
                            Suggestion only · confirm before sharing.
                        </p>
                    </div>
                </details>
            )}
        </section>
    );
}

export function ConfirmSection({
    finalized,
    answerState,
    approval,
    suggestionChanged,
    onConfirmAnswer,
    onChangeAnswer,
}: Pick<
    HiderQuestionPanelProps,
    | "finalized"
    | "answerState"
    | "approval"
    | "suggestionChanged"
    | "onConfirmAnswer"
    | "onChangeAnswer"
>) {
    const selected = answerState.selected;
    if (selected === null) return null;
    const kind = finalized.question.kind;
    return (
        <section className={styles.section} data-testid="hider-confirm-section">
            <p
                className={styles.confirmChoice}
                data-testid="hider-confirmed-answer"
                data-confirmed={approval ? approval.answer : "none"}
                aria-live="polite"
            >
                {hiderAnswerLabel(kind, selected)}
            </p>
            <SuggestionChangedNotice visible={suggestionChanged} />
            <div className={styles.confirmRow}>
                <button
                    type="button"
                    autoFocus
                    className={`${styles.confirmButton} ${styles.actionButton}`}
                    onClick={onConfirmAnswer}
                    data-testid="hider-confirm-answer"
                >
                    <HiderIcon name="check" />
                    Confirm answer
                </button>
                <button
                    type="button"
                    className={`${panelStyles.button} ${styles.actionButton}`}
                    onClick={onChangeAnswer}
                    data-testid="hider-change-answer"
                >
                    <HiderIcon name="edit" />
                    Change answer
                </button>
            </div>
        </section>
    );
}

export function ShareSection({
    finalized,
    approval,
    suggestionChanged,
    onChangeAnswer,
}: Pick<
    HiderQuestionPanelProps,
    "finalized" | "approval" | "suggestionChanged" | "onChangeAnswer"
>) {
    if (!approval) return null;
    return (
        <section className={styles.section} data-testid="hider-share-section">
            <p
                className={styles.confirmedText}
                data-testid="hider-confirmed-answer"
                data-confirmed={approval.answer}
                aria-live="polite"
            >
                Confirmed answer:{" "}
                <span className={styles.confirmedTextStrong}>
                    {hiderAnswerLabel(finalized.question.kind, approval.answer)}
                </span>
            </p>
            <SuggestionChangedNotice visible={suggestionChanged} />
            <TextHandoff
                shareKey={`${finalized.reference}:${approval.answer}`}
                shareLabel="Share answer"
                prepare={() => buildAnswerMessage(finalized, approval.answer)}
                testId="hider-answer-handoff"
            />
            <button
                type="button"
                className={`${panelStyles.text} ${styles.changeAnswer}`}
                onClick={onChangeAnswer}
                data-testid="hider-change-answer"
            >
                <HiderIcon name="edit" />
                Change answer
            </button>
        </section>
    );
}

export function BasemapRow({
    mapStyle,
    onToggleMapStyle,
}: Pick<HiderQuestionPanelProps, "mapStyle" | "onToggleMapStyle">) {
    return (
        <div className={styles.basemapRow}>
            <span>
                Basemap · {basemapLabel(mapStyle)}
            </span>
            <button
                type="button"
                className={panelStyles.text}
                onClick={onToggleMapStyle}
                data-testid="hider-map-style"
                aria-pressed={mapStyle === "dark"}
            >
                {mapStyle === "dark" ? "Light map" : "Dark map"}
            </button>
        </div>
    );
}
