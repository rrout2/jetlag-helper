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
import PanelIcon from "../PanelIcon";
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

export function QuestionDetails({
    finalized,
}: Pick<HiderQuestionPanelProps, "finalized">) {
    const description = describeQuestion(finalized.question);
    const question = finalized.question;
    return (
        <section className={styles.section} data-testid="hider-question-details">
            <h2 className={styles.sectionHeading}>
                <PanelIcon name={question.kind} />
                Question details
            </h2>
            <strong className={styles.questionTitle}>{description.title}</strong>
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
                    <span className={styles.factValue} data-testid="hider-radar-radius">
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
        </section>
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
            <h2 className={styles.sectionHeading}>
                <HiderIcon name="pin" />
                Hider location · private
            </h2>
            <div
                className={styles.pinStatus}
                data-testid="hider-pin-status"
                data-pin-state={status.state}
                aria-live="polite"
            >
                <span className={styles.pinStateLabel}>{status.title}</span>
                {status.point && (
                    <span className={styles.coordLine} data-testid="hider-pin-coords">
                        {formatClueCoordinates(status.point)}
                    </span>
                )}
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
                            Adjust on map
                        </button>
                    )}
                    <button
                        type="button"
                        className={`${panelStyles.text} ${styles.actionButton}`}
                        onClick={onCancelPlacement}
                        data-testid="hider-cancel-pin"
                    >
                        <HiderIcon name="close" />
                        Cancel pin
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
                        Correct pin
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
            <p className={styles.privateNote}>
                Private · stays on this device and never enters the reply.
            </p>
        </section>
    );
}

export function LocationSummary({
    hiderLocation,
    onStartPlacement,
    onClearLocation,
}: Pick<
    HiderQuestionPanelProps,
    "hiderLocation" | "onStartPlacement" | "onClearLocation"
>) {
    if (hiderLocation === null) {
        return (
            <div className={styles.locationSummary} data-testid="hider-location-summary">
                <div
                    className={styles.pinStatus}
                    data-testid="hider-pin-status"
                    data-pin-state="none"
                    aria-live="polite"
                >
                    <span className={styles.pinStateLabel}>
                        <HiderIcon name="pin" />
                        No Hider location saved
                    </span>
                </div>
                <div className={styles.summaryActions}>
                    <button
                        type="button"
                        className={`${panelStyles.text} ${styles.actionButton}`}
                        onClick={onStartPlacement}
                        data-testid="hider-set-pin"
                    >
                        <HiderIcon name="pin" />
                        Set location
                    </button>
                </div>
            </div>
        );
    }
    return (
        <div className={styles.locationSummary} data-testid="hider-location-summary">
            <div
                className={styles.pinStatus}
                data-testid="hider-pin-status"
                data-pin-state="confirmed"
                aria-live="polite"
            >
                <span className={styles.pinStateLabel}>
                    <HiderIcon name="pin" />
                    Confirmed Hider pin
                </span>
                <span className={styles.coordLine} data-testid="hider-pin-coords">
                    {formatClueCoordinates(hiderLocation)}
                </span>
            </div>
            <div className={styles.summaryActions}>
                <button
                    type="button"
                    className={`${panelStyles.text} ${styles.actionButton}`}
                    onClick={onStartPlacement}
                    data-testid="hider-correct-pin"
                >
                    <HiderIcon name="edit" />
                    Correct pin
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
        </div>
    );
}

export function AssistanceSection({
    assistance,
}: Pick<HiderQuestionPanelProps, "assistance">) {
    const suggestionLabel = assistance.suggestion === null
        ? null
        : hiderAnswerLabel(assistance.kind, assistance.suggestion);
    return (
        <section
            className={styles.section}
            data-testid="hider-assistance"
            data-suggestion={assistance.suggestion ?? "none"}
        >
            <h2 className={styles.sectionHeading}>Map assistance</h2>
            {suggestionLabel ? (
                <p className={styles.suggestion} data-testid="hider-suggestion">
                    Suggested answer: <strong>{suggestionLabel}</strong>
                </p>
            ) : (
                <p className={styles.suggestion} data-testid="hider-suggestion">
                    No suggestion available
                </p>
            )}
            {assistance.explanation && (
                <p
                    className={panelStyles.hint}
                    data-testid="hider-assistance-explanation"
                >
                    {assistance.explanation}
                </p>
            )}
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
            <p className={panelStyles.hint}>
                Advisory only · choosing never confirms an answer.
            </p>
        </section>
    );
}

export function AnswerSection({
    finalized,
    assistance,
    answerState,
    approval,
    suggestionChanged,
    onSelectAnswer,
    onConfirmAnswer,
}: Pick<
    HiderQuestionPanelProps,
    | "finalized"
    | "assistance"
    | "answerState"
    | "approval"
    | "suggestionChanged"
    | "onSelectAnswer"
    | "onConfirmAnswer"
>) {
    const kind = finalized.question.kind;
    const options = hiderAnswerOptions(kind);
    return (
        <section className={styles.section} data-testid="hider-answer-section">
            <h2 className={styles.sectionHeading}>Your answer</h2>
            <div
                className={styles.answerOptions}
                role="group"
                aria-label="Choose an answer"
            >
                {options.map((option) => {
                    const selected = answerState.selected === option.answer;
                    const confirmed = approval?.answer === option.answer;
                    const suggested = assistance.suggestion === option.answer;
                    const badges = [
                        suggested ? "Suggested" : null,
                        selected ? "Selected" : null,
                        confirmed ? "Confirmed" : null,
                    ].filter(Boolean);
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
                            <span className={styles.answerState}>
                                {badges.join(" · ")}
                            </span>
                        </button>
                    );
                })}
            </div>
            <p
                className={styles.confirmedText}
                data-testid="hider-confirmed-answer"
                data-confirmed={approval ? approval.answer : "none"}
                aria-live="polite"
            >
                {approval ? (
                    <>
                        Confirmed answer:{" "}
                        <span className={styles.confirmedTextStrong}>
                            {hiderAnswerLabel(kind, approval.answer)}
                        </span>
                    </>
                ) : (
                    "No confirmed answer yet. Confirm before sharing."
                )}
            </p>
            <div className={styles.confirmRow}>
                <button
                    type="button"
                    className={`${styles.confirmButton} ${styles.actionButton}`}
                    disabled={answerState.selected === null}
                    onClick={onConfirmAnswer}
                    data-testid="hider-confirm-answer"
                >
                    <HiderIcon name="check" />
                    Confirm answer
                </button>
            </div>
            {suggestionChanged && (
                <p
                    className={panelStyles.hint}
                    role="status"
                    data-testid="hider-suggestion-changed"
                >
                    Suggestion changed · confirmed answer unchanged.
                </p>
            )}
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
            <h2 className={styles.sectionHeading}>
                <HiderIcon name="share" />
                Share answer
            </h2>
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
            {suggestionChanged && (
                <p
                    className={panelStyles.hint}
                    role="status"
                    data-testid="hider-suggestion-changed"
                >
                    Suggestion changed · confirmed answer unchanged.
                </p>
            )}
            <TextHandoff
                shareKey={`${finalized.reference}:${approval.answer}`}
                shareLabel="Share answer"
                prepare={() => buildAnswerMessage(finalized, approval.answer)}
                testId="hider-answer-handoff"
            />
            <button
                type="button"
                className={`${panelStyles.button} ${styles.changeAnswer}`}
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
