import {
    AnswerSection,
    AssistanceSection,
    BasemapRow,
    PinSection,
    QuestionDetails,
    ShareSection,
    type HiderQuestionPanelProps,
} from "./HiderQuestionSections";

/** The Hider's question details, private pin, advisory suggestion and answer actions. */
export default function HiderQuestionPanel(props: HiderQuestionPanelProps) {
    const { finalized } = props;
    return (
        <div data-testid="hider-question-panel" data-question-kind={finalized.question.kind}>
            <QuestionDetails finalized={finalized} />
            <PinSection {...props} />
            <AssistanceSection assistance={props.assistance} />
            <AnswerSection
                finalized={finalized}
                assistance={props.assistance}
                answerState={props.answerState}
                approval={props.approval}
                suggestionChanged={props.suggestionChanged}
                onSelectAnswer={props.onSelectAnswer}
                onConfirmAnswer={props.onConfirmAnswer}
            />
            <ShareSection finalized={finalized} approval={props.approval} />
            <BasemapRow
                mapStyle={props.mapStyle}
                onToggleMapStyle={props.onToggleMapStyle}
            />
        </div>
    );
}
