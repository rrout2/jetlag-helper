import { Layer, Source } from "react-map-gl/mapbox";
import type { Area } from "../../utils/clues";
import type { ActiveWalk } from "../../utils/liveWalk";
import type { ThermometerSides } from "../../utils/thermometerQuestion";
import Line from "../Line/Line";
import {
    INSPECTED_CLUE_COLOR,
    MATCHING_COLOR,
    OUTCOME_COLOR,
    PENDING_COLOR,
    RADAR_COLOR,
    THERMOMETER_START_COLOR,
} from "./mapColors";

export type QuestionOverlaysProps = {
    panelView: string | null;
    radarPreview: Area | null;
    radarOutcomeArea: Area | null;
    matchingRegion: Area | null;
    matchingOutcomeArea: Area | null;
    pendingArea: Area | null;
    /** Actual map effect of an answer being reviewed before it is recorded. */
    answerPreviewArea: Area | null;
    inspectedClueArea: Area | null;
    thermometerOutcomeArea: Area | null;
    thermometerSideAreas: ThermometerSides | null;
    activeWalk: ActiveWalk | null;
};

function areaSource(
    id: string,
    area: Area,
    color: string,
    fillOpacity: number,
    lineWidth: number
) {
    return (
        <Source
            id={id}
            type="geojson"
            data={{ type: "Feature", geometry: area, properties: {} }}
        >
            <Layer type="fill" paint={{ "fill-color": color, "fill-opacity": fillOpacity }} />
            <Layer type="line" paint={{ "line-color": color, "line-width": lineWidth }} />
        </Source>
    );
}

/**
 * Everything that exists only while a question is being configured or
 * inspected: the live Radar circle, the Matching region, a pending question's
 * frozen configuration, an inspected clue, the Thermometer divider and both
 * answer previews. Temporary layers disappear with the panel.
 */
export default function QuestionOverlays({
    panelView,
    radarPreview,
    radarOutcomeArea,
    matchingRegion,
    matchingOutcomeArea,
    pendingArea,
    answerPreviewArea,
    inspectedClueArea,
    thermometerOutcomeArea,
    thermometerSideAreas,
    activeWalk,
}: QuestionOverlaysProps) {
    return (
        <>
            {radarPreview && (
                <Source
                    id="radar-preview"
                    type="geojson"
                    data={{ type: "Feature", geometry: radarPreview, properties: {} }}
                >
                    <Layer
                        type="line"
                        paint={{
                            "line-color": RADAR_COLOR,
                            "line-width": 2,
                            "line-dasharray": [2, 2],
                        }}
                    />
                </Source>
            )}
            {radarOutcomeArea &&
                areaSource("radar-outcome-preview", radarOutcomeArea, OUTCOME_COLOR, 0.24, 2)}
            {panelView === "matching" && matchingRegion &&
                areaSource("matching-region", matchingRegion, MATCHING_COLOR, 0.12, 2.5)}
            {matchingOutcomeArea &&
                areaSource("matching-outcome-preview", matchingOutcomeArea, OUTCOME_COLOR, 0.28, 2)}
            {panelView === "pending" && pendingArea &&
                areaSource("pending-question-area", pendingArea, PENDING_COLOR, 0.16, 2.5)}
            {answerPreviewArea &&
                areaSource(
                    "answer-preview-outcome",
                    answerPreviewArea,
                    OUTCOME_COLOR,
                    0.24,
                    2
                )}
            {inspectedClueArea && (
                <Source
                    id="inspected-clue-area"
                    type="geojson"
                    data={{ type: "Feature", geometry: inspectedClueArea, properties: {} }}
                >
                    {/* Outline only: a fill would tint the whole viewport whenever
                        a large clue region covers the visible map. */}
                    <Layer
                        type="line"
                        paint={{ "line-color": INSPECTED_CLUE_COLOR, "line-width": 3 }}
                    />
                </Source>
            )}
            {thermometerSideAreas && panelView === "thermometer" && (
                thermometerSideAreas.dividerArcs.map((arc, index) => (
                    <Line key={index} coords={arc} color={RADAR_COLOR} width={2} />
                ))
            )}
            {activeWalk?.finish && (
                <Line
                    coords={[activeWalk.start, activeWalk.finish]}
                    color={THERMOMETER_START_COLOR}
                    width={2}
                />
            )}
            {thermometerOutcomeArea &&
                areaSource(
                    "thermometer-outcome-preview",
                    thermometerOutcomeArea,
                    OUTCOME_COLOR,
                    0.24,
                    2
                )}
        </>
    );
}
