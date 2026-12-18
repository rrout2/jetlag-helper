import { Fragment } from "react";
import { Layer, Marker, Source } from "react-map-gl/mapbox";

import type { CluePoint } from "../../utils/clues";
import { areaBounds } from "../../utils/clues";
import type { HiderAssistance } from "../../utils/hiderAssistance";
import {
    CLUE_BOUNDARY_COLOR,
    isLandmarkLayer,
    landmarkMarkerStyle,
} from "../../utils/landmarkLayers";
import { radarRadiusLabel } from "../../utils/radarQuestion";
import type { QuestionContent } from "../../utils/shareLinks";
import Line from "../Line/Line";
import {
    HIDER_CANDIDATE_PIN_COLOR,
    HIDER_PIN_COLOR,
    INSPECTED_CLUE_COLOR,
    MATCHING_COLOR,
    RADAR_COLOR,
    THERMOMETER_FINISH_COLOR,
    THERMOMETER_START_COLOR,
} from "../SeekerMap/mapColors";
import styles from "./Hider.module.css";

export type HiderMapOverlaysProps = {
    question: QuestionContent;
    assistance: HiderAssistance;
    confirmedPin: CluePoint | null;
    candidatePin: CluePoint | null;
};

function labelClass(strong: boolean): string {
    return strong
        ? `${styles.markerLabel} ${styles.markerLabelStrong}`
        : styles.markerLabel;
}

function PointMarker({
    point,
    color,
    label,
    testId,
    strong = false,
}: {
    point: CluePoint;
    color: string;
    label: string;
    testId: string;
    strong?: boolean;
}) {
    return (
        <Marker longitude={point.longitude} latitude={point.latitude} anchor="center">
            <div
                className={styles.mapMarker}
                data-testid={testId}
                aria-label={label}
            >
                <span
                    className={styles.markerDot}
                    style={{ background: color }}
                />
                <span className={labelClass(strong)}>{label}</span>
            </div>
        </Marker>
    );
}

/** Map features and overlays for the Hider's Radar, Matching or Thermometer question. */
export default function HiderMapOverlays({
    question,
    assistance,
    confirmedPin,
    candidatePin,
}: HiderMapOverlaysProps) {
    return (
        <>
            {question.kind === "radar" && (
                <>
                    {assistance.kind === "radar" && assistance.geometry && (
                        <Source
                            id="hider-radar-circle"
                            type="geojson"
                            data={{
                                type: "Feature",
                                properties: {},
                                geometry: assistance.geometry.circle,
                            }}
                        >
                            <Layer
                                type="fill"
                                paint={{
                                    "fill-color": RADAR_COLOR,
                                    "fill-opacity": 0.08,
                                }}
                            />
                            <Layer
                                type="line"
                                paint={{
                                    "line-color": RADAR_COLOR,
                                    "line-width": 2,
                                }}
                            />
                        </Source>
                    )}
                    <PointMarker
                        point={question.center}
                        color={RADAR_COLOR}
                        label={`Center · ${radarRadiusLabel(question.radiusMiles)}`}
                        testId="hider-radar-center"
                        strong
                    />
                </>
            )}

            {question.kind === "thermometer" && assistance.kind === "thermometer" && (
                <>
                    {assistance.sides && (
                        <Line
                            coords={assistance.sides.divider}
                            color={RADAR_COLOR}
                            width={2}
                        />
                    )}
                    <PointMarker
                        point={question.start}
                        color={THERMOMETER_START_COLOR}
                        label="Start"
                        testId="hider-thermometer-start"
                        strong
                    />
                    <PointMarker
                        point={question.finish}
                        color={THERMOMETER_FINISH_COLOR}
                        label="Finish"
                        testId="hider-thermometer-finish"
                        strong
                    />
                </>
            )}

            {question.kind === "matching" && assistance.kind === "matching" && (
                <>
                    {assistance.assistance.features
                        .filter((feature) => feature.kind === "landmark")
                        .map((feature) => {
                            if (feature.kind !== "landmark") return null;
                            const hiderMatch =
                                feature.sourceKey ===
                                assistance.assistance.hiderMatch?.sourceKey;
                            return (
                                <Marker
                                    key={feature.sourceKey}
                                    longitude={feature.point.longitude}
                                    latitude={feature.point.latitude}
                                    anchor="center"
                                >
                                    <div
                                        className={styles.mapMarker}
                                        data-testid="hider-landmark-marker"
                                        data-landmark-name={feature.label}
                                        data-selected={feature.selected ? "true" : "false"}
                                        data-hider-match={hiderMatch ? "true" : "false"}
                                        aria-label={feature.label}
                                    >
                                        <span
                                            className={styles.markerDot}
                                            style={{
                                                ...(isLandmarkLayer(feature.category)
                                                    ? landmarkMarkerStyle(feature.category)
                                                    : { background: MATCHING_COLOR }),
                                                width: "16px",
                                                height: "16px",
                                            }}
                                        />
                                        <span
                                            className={labelClass(
                                                feature.selected || hiderMatch
                                            )}
                                        >
                                            {feature.label}
                                        </span>
                                    </div>
                                </Marker>
                            );
                        })}

                    {assistance.assistance.features
                        .filter((feature) => feature.kind === "district")
                        .map((feature) => {
                            if (feature.kind !== "district") return null;
                            const hiderMatch =
                                feature.sourceKey ===
                                assistance.assistance.hiderMatch?.sourceKey;
                            const selected = feature.selected;
                            const color = selected
                                ? MATCHING_COLOR
                                : hiderMatch
                                    ? INSPECTED_CLUE_COLOR
                                    : CLUE_BOUNDARY_COLOR;
                            const bounds = areaBounds(feature.geometry);
                            const center = bounds
                                ? {
                                      longitude: (bounds[0][0] + bounds[1][0]) / 2,
                                      latitude: (bounds[0][1] + bounds[1][1]) / 2,
                                  }
                                : null;
                            return (
                                <Fragment key={feature.sourceKey}>
                                    <Source
                                        id={`hider-district-${feature.sourceKey}`}
                                        type="geojson"
                                        data={{
                                            type: "Feature",
                                            properties: {},
                                            geometry: feature.geometry,
                                        }}
                                    >
                                        <Layer
                                            type="fill"
                                            paint={{
                                                "fill-color": color,
                                                "fill-opacity": selected
                                                    ? 0.16
                                                    : hiderMatch
                                                        ? 0.1
                                                        : 0.025,
                                            }}
                                        />
                                        <Layer
                                            type="line"
                                            paint={{
                                                "line-color": color,
                                                "line-width": selected
                                                    ? 3
                                                    : hiderMatch
                                                        ? 2.5
                                                        : 1.5,
                                                ...(hiderMatch && !selected
                                                    ? { "line-dasharray": [2, 2] }
                                                    : {}),
                                            }}
                                        />
                                    </Source>
                                    {center && (
                                        <Marker
                                            longitude={center.longitude}
                                            latitude={center.latitude}
                                            anchor="center"
                                        >
                                            <div
                                                className={styles.mapMarker}
                                                data-testid="hider-district-label"
                                                data-district-number={feature.districtNumber}
                                                data-selected={selected ? "true" : "false"}
                                                data-hider-match={
                                                    hiderMatch ? "true" : "false"
                                                }
                                                aria-label={feature.label}
                                            >
                                                <span
                                                    className={labelClass(
                                                        selected || hiderMatch
                                                    )}
                                                >
                                                    {feature.label}
                                                </span>
                                            </div>
                                        </Marker>
                                    )}
                                </Fragment>
                            );
                        })}
                </>
            )}

            {confirmedPin && (
                <Marker
                    longitude={confirmedPin.longitude}
                    latitude={confirmedPin.latitude}
                    anchor="center"
                >
                    <div
                        className={styles.hiderPin}
                        data-testid="hider-pin"
                        role="img"
                        aria-label="Confirmed Hider pin"
                    >
                        <span
                            className={styles.hiderPinDot}
                            style={{ background: HIDER_PIN_COLOR }}
                        />
                        <span className={labelClass(true)}>Your pin</span>
                    </div>
                </Marker>
            )}

            {candidatePin && (
                <Marker
                    longitude={candidatePin.longitude}
                    latitude={candidatePin.latitude}
                    anchor="center"
                >
                    <div
                        className={styles.hiderCandidate}
                        data-testid="hider-candidate-pin"
                        role="img"
                        aria-label="Tentative Hider pin"
                    >
                        <span
                            className={styles.hiderCandidateDot}
                            style={{ background: HIDER_CANDIDATE_PIN_COLOR }}
                        />
                        <span className={styles.markerLabel}>Pin candidate</span>
                    </div>
                </Marker>
            )}
        </>
    );
}
