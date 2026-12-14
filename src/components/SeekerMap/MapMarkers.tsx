import type { Ref } from "react";
import { Marker } from "react-map-gl/mapbox";
import type { MapCoordinates } from "../../consts/coordinates";
import { landmarkMarkerStyle, type LandmarkLayer } from "../../utils/landmarkLayers";
import type { Clue, CluePoint } from "../../utils/clues";
import type { LandmarkGroup } from "../../hooks/useMapLayers";
import styles from "../../App.module.css";
import { RADAR_COLOR, THERMOMETER_FINISH_COLOR, THERMOMETER_START_COLOR } from "./mapColors";

export type MapMarkersProps = {
    radarCenter: CluePoint | null;
    radarPinRef: Ref<HTMLDivElement>;
    clues: readonly Clue[];
    /** The record being corrected, whose marker the editor replaces. */
    editingRadarId: string | null;
    thermometerStart: CluePoint | null;
    thermometerFinish: CluePoint | null;
    landmarkGroups: readonly LandmarkGroup[];
    onSelectLandmark: (layer: LandmarkLayer, point: MapCoordinates) => void;
};

const ENDPOINT_PIN_STYLE = {
    width: "16px",
    height: "16px",
    borderRadius: "50%",
    border: "3px solid #fff",
    boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.45)",
    pointerEvents: "none" as const,
};

function endpointPin(testId: string, color: string) {
    return (
        <div
            data-testid={testId}
            style={{ ...ENDPOINT_PIN_STYLE, background: color }}
        />
    );
}

/**
 * Pins and markers: the seeker's captured point, recorded Radar centers, both
 * Thermometer endpoints and every landmark in a visible layer. Landmark taps
 * are placement, matching override or a no-op, decided by the caller.
 */
export default function MapMarkers({
    radarCenter,
    radarPinRef,
    clues,
    editingRadarId,
    thermometerStart,
    thermometerFinish,
    landmarkGroups,
    onSelectLandmark,
}: MapMarkersProps) {
    return (
        <>
            {radarCenter && (
                <Marker
                    longitude={radarCenter.longitude}
                    latitude={radarCenter.latitude}
                    anchor="center"
                >
                    <div
                        ref={radarPinRef}
                        className={styles.radarPin}
                        style={{ backgroundColor: RADAR_COLOR }}
                        data-testid="radar-center-pin"
                    />
                </Marker>
            )}
            {clues.map((clue) => clue.kind === "radar" && clue.enabled &&
                clue.id !== editingRadarId && (
                <Marker
                    key={clue.id}
                    longitude={clue.center.longitude}
                    latitude={clue.center.latitude}
                    anchor="center"
                >
                    <div
                        className={`${styles.radarPin} ${styles.savedRadarPin}`}
                        style={{ backgroundColor: RADAR_COLOR }}
                    />
                </Marker>
            ))}
            {thermometerStart && (
                <Marker
                    longitude={thermometerStart.longitude}
                    latitude={thermometerStart.latitude}
                    anchor="center"
                >
                    {endpointPin("thermometer-start-pin", THERMOMETER_START_COLOR)}
                </Marker>
            )}
            {thermometerFinish && (
                <Marker
                    longitude={thermometerFinish.longitude}
                    latitude={thermometerFinish.latitude}
                    anchor="center"
                >
                    {endpointPin("thermometer-finish-pin", THERMOMETER_FINISH_COLOR)}
                </Marker>
            )}
            {landmarkGroups.flatMap(({ layer, points }) => points.map((point) => (
                <Marker
                    key={`${layer}-${point.longitude}-${point.latitude}`}
                    longitude={point.longitude}
                    latitude={point.latitude}
                    anchor="center"
                    onClick={(event) => {
                        event.originalEvent.stopPropagation();
                        onSelectLandmark(layer, point);
                    }}
                >
                    <div
                        data-landmark-layer={layer}
                        data-landmark-name={point.name ?? ""}
                        style={{
                            ...landmarkMarkerStyle(layer),
                            width: "18px",
                            height: "18px",
                            border: "2px solid #fff",
                            boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.45)",
                        }}
                    />
                </Marker>
            )))}
        </>
    );
}
