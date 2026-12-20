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
    onStartPlacement: () => void;
    onConfirmPlacement: () => void;
    onCancelPlacement: () => void;
    onAdjustPlacement: () => void;
    onClearLocation: () => void;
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
            <h2 className={styles.sectionHeading}>Question details</h2>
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
>) {
    const status = hiderPinStatus(
        hiderLocation,
        candidate,
        candidateSource,
        isPlacing,
        locationStatus
    );
    return (
        <section className={styles.section} data-testid="hider-pin-section">
            <h2 className={styles.sectionHeading}>Hider location · private</h2>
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
                        className={panelStyles.button}
                        disabled={candidate === null}
                        onClick={onConfirmPlacement}
                        data-testid="hider-confirm-pin"
                    >
                        Confirm pin
                    </button>
                    {crosshairMode && candidate !== null && (
                        <button
                            type="button"
                            className={panelStyles.button}
                            onClick={onAdjustPlacement}
                            data-testid="hider-adjust-pin"
                        >
                            Adjust on map
                        </button>
                    )}
                    <button
                        type="button"
                        className={panelStyles.text}
                        onClick={onCancelPlacement}
                        data-testid="hider-cancel-pin"
                    >
                        Cancel pin
                    </button>
                </div>
            ) : hiderLocation ? (
                <div className={styles.pinActions}>
                    <button
                        type="button"
                        className={panelStyles.button}
                        onClick={onStartPlacement}
                        data-testid="hider-correct-pin"
                    >
                        Correct pin
                    </button>
                    <button
                        type="button"
                        className={panelStyles.text}
                        onClick={onClearLocation}
                        data-testid="hider-clear-pin"
                    >
                        Clear pin
                    </button>
                </div>
            ) : (
                <div className={styles.pinActions}>
                    <button
                        type="button"
                        className={panelStyles.button}
                        onClick={onStartPlacement}
                        data-testid="hider-set-pin"
                    >
                        Set Hider location
                    </button>
                </div>
            )}
            <p className={styles.privateNote}>
                Only a confirmed pin is used for map assistance. It stays on this
                device and is never included in the reply or links.
            </p>
        </section>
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
                Suggestions are advisory. Placing a pin or choosing an option never
                confirms an answer.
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
                            <strong>{option.label}</strong>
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
                    "No confirmed answer yet. Confirm the answer shown before sharing."
                )}
            </p>
            <div className={styles.confirmRow}>
                <button
                    type="button"
                    className={styles.confirmButton}
                    disabled={answerState.selected === null || approval !== null}
                    onClick={onConfirmAnswer}
                    data-testid="hider-confirm-answer"
                >
                    Confirm answer
                </button>
            </div>
            {suggestionChanged && (
                <p
                    className={panelStyles.hint}
                    role="status"
                    data-testid="hider-suggestion-changed"
                >
                    The suggestion changed, but your confirmed answer stays unchanged
                    until you choose and confirm a revision.
                </p>
            )}
        </section>
    );
}

export function ShareSection({
    finalized,
    approval,
}: Pick<HiderQuestionPanelProps, "finalized" | "approval">) {
    return (
        <section className={styles.section} data-testid="hider-share-section">
            <h2 className={styles.sectionHeading}>Share answer</h2>
            {!approval && (
                <p className={panelStyles.hint} data-testid="hider-share-hint">
                    Confirm your answer before sharing or copying it.
                </p>
            )}
            <TextHandoff
                shareKey={approval
                    ? `${finalized.reference}:${approval.answer}`
                    : null}
                shareLabel="Share answer"
                disabled={!approval}
                prepare={() => {
                    if (!approval) {
                        throw new Error("Confirm answer before sharing.");
                    }
                    return buildAnswerMessage(finalized, approval.answer);
                }}
                testId="hider-answer-handoff"
            />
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
