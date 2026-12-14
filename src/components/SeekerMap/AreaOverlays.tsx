import type { FeatureCollection } from "geojson";
import { Layer, Source } from "react-map-gl/mapbox";
import { CLUE_BOUNDARY_COLOR } from "../../utils/landmarkLayers";
import type { Area } from "../../utils/clues";
import type { ClueBoundaryCell } from "../../hooks/useMapLayers";
import Line from "../Line/Line";
import {
    BOUNDARY_HIT_COLOR,
    DISABLED_BOUNDARY_COLOR,
    ELIMINATED_AREA_COLOR,
    RECORDED_CLUE_BOUNDARY_HIT_LAYER,
    REMAINING_AREA_COLOR,
    REMOVED_AREA_OPACITY,
} from "./mapColors";

export type AreaOverlaysProps = {
    overlayVisible: boolean;
    hasActiveClues: boolean;
    eliminatedArea: Area | null;
    searchArea: Area | null;
    clueBoundariesVisible: boolean;
    /** Recorded clue outlines, including their enabled flag. */
    recordedClueBoundaries: FeatureCollection | null;
    clueBoundaryCells: readonly ClueBoundaryCell[];
};

/**
 * The persistent map context: eliminated territory darkened, the possible area
 * outlined, and every recorded or generated clue boundary. Streets and transit
 * stay readable because the darkened fill is translucent.
 */
export default function AreaOverlays({
    overlayVisible,
    hasActiveClues,
    eliminatedArea,
    searchArea,
    clueBoundariesVisible,
    recordedClueBoundaries,
    clueBoundaryCells,
}: AreaOverlaysProps) {
    return (
        <>
            {overlayVisible && hasActiveClues && eliminatedArea && (
                <Source
                    id="eliminated-area"
                    type="geojson"
                    data={{ type: "Feature", geometry: eliminatedArea, properties: {} }}
                >
                    <Layer
                        type="fill"
                        paint={{
                            "fill-color": ELIMINATED_AREA_COLOR,
                            "fill-opacity": REMOVED_AREA_OPACITY,
                        }}
                    />
                </Source>
            )}
            {overlayVisible && hasActiveClues && searchArea && (
                <Source
                    id="remaining-search-area"
                    type="geojson"
                    data={{ type: "Feature", geometry: searchArea, properties: {} }}
                >
                    <Layer
                        type="line"
                        paint={{ "line-color": REMAINING_AREA_COLOR, "line-width": 3 }}
                    />
                </Source>
            )}
            {clueBoundariesVisible &&
                recordedClueBoundaries &&
                recordedClueBoundaries.features.length > 0 && (
                <Source id="recorded-clue-boundaries" type="geojson" data={recordedClueBoundaries}>
                    <Layer
                        id={RECORDED_CLUE_BOUNDARY_HIT_LAYER}
                        type="line"
                        paint={{
                            "line-color": BOUNDARY_HIT_COLOR,
                            "line-width": 18,
                            "line-opacity": 0.01,
                        }}
                    />
                    <Layer
                        id="recorded-clue-boundary"
                        type="line"
                        filter={["==", ["get", "enabled"], true]}
                        paint={{ "line-color": CLUE_BOUNDARY_COLOR, "line-width": 2.5 }}
                    />
                    <Layer
                        id="recorded-clue-boundary-disabled"
                        type="line"
                        filter={["==", ["get", "enabled"], false]}
                        paint={{
                            "line-color": DISABLED_BOUNDARY_COLOR,
                            "line-width": 1.5,
                            "line-dasharray": [2, 2],
                        }}
                    />
                </Source>
            )}
            {clueBoundariesVisible && clueBoundaryCells.map(({ key, cell }) => (
                <Line key={key} coords={cell} color={CLUE_BOUNDARY_COLOR} width={2} />
            ))}
        </>
    );
}
