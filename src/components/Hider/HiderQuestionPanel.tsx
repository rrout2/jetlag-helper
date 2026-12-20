import { GuidedStep } from "../GuidedStep";
import {
    AnswerSection,
    AssistanceSection,
    BasemapRow,
    LocationSummary,
    PinSection,
    QuestionDetails,
    ShareSection,
    type HiderQuestionPanelProps,
} from "./HiderQuestionSections";
import {
    HIDER_STEP_LABELS,
    hiderFlowSteps,
} from "./hiderQuestionUi";
import styles from "./Hider.module.css";

/**
 * One decision per guided Hider screen: private location, answer choice, or
 * sharing a confirmed answer. The map stays visible behind the compact sheet.
 */
export default function HiderQuestionPanel(props: HiderQuestionPanelProps) {
    const { finalized, screen, approval } = props;
    const flow = hiderFlowSteps(props.hiderLocation !== null || screen === "location");
    const steps = flow.map((step) => HIDER_STEP_LABELS[step]);
    const current = Math.max(0, flow.indexOf(screen));
    const prompt = (() => {
        if (screen === "location") {
            return props.hiderLocation ? "Change private location" : "Set private location";
        }
        if (screen === "share") return "Share confirmed answer";
        if (props.answerState.selected !== null) return "Confirm your answer";
        if (props.assistance.suggestion !== null) return "Review suggested answer";
        return "Choose your answer";
    })();

    function onStep(index: number) {
        if (index >= current) return;
        const target = flow[index];
        if (!target) return;
        if (target === "location") {
            props.onStartPlacement();
        } else if (target === "answer") {
            props.onChangeAnswer();
        }
    }

    return (
        <div
            data-testid="hider-question-panel"
            data-question-kind={finalized.question.kind}
            data-hider-step={screen}
        >
            <div className={styles.guided}>
                <GuidedStep
                    steps={steps}
                    current={current}
                    onStep={onStep}
                    prompt={prompt}
                />
                <div className={styles.stepBody}>
                    <QuestionDetails finalized={finalized} />
                    {screen === "location" ? (
                        props.placementActive ? null : <PinSection {...props} />
                    ) : (
                        <>
                            <LocationSummary
                                hiderLocation={props.hiderLocation}
                                onStartPlacement={props.onStartPlacement}
                                onClearLocation={props.onClearLocation}
                            />
                            {screen === "answer" ? (
                                <>
                                    <AssistanceSection assistance={props.assistance} />
                                    <AnswerSection
                                        finalized={finalized}
                                        assistance={props.assistance}
                                        answerState={props.answerState}
                                        approval={approval}
                                        suggestionChanged={props.suggestionChanged}
                                        onSelectAnswer={props.onSelectAnswer}
                                        onConfirmAnswer={props.onConfirmAnswer}
                                    />
                                </>
                            ) : (
                                <ShareSection
                                    finalized={finalized}
                                    approval={approval}
                                    suggestionChanged={props.suggestionChanged}
                                    onChangeAnswer={props.onChangeAnswer}
                                />
                            )}
                        </>
                    )}
                </div>
            </div>
            <BasemapRow
                mapStyle={props.mapStyle}
                onToggleMapStyle={props.onToggleMapStyle}
            />
        </div>
    );
}
