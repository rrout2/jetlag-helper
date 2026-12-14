import { useMemo } from "react";
import type { MapCoordinates } from "../consts/coordinates.ts";
import {
    landmarkCoordinates,
    withTemporaryLayer,
    type LandmarkLayer,
} from "../utils/landmarkLayers.ts";
import type { CluePoint } from "../utils/clues.ts";
import type { MapStatusType } from "../consts/mapLayers.ts";
import { voronoiCells } from "../utils/voronoi.ts";

export type LandmarkGroup = {
    layer: LandmarkLayer;
    points: readonly MapCoordinates[];
    cells: (CluePoint[] | null)[];
};

export type ClueBoundaryCell = {
    key: string;
    cell: CluePoint[];
};

/**
 * Paintable landmark layers: saved choices combined with the temporary layer a
 * question is using right now, each with its Voronoi cells for boundaries and
 * nearest-landmark selection.
 */
export function useMapLayers(
    landmarkLayers: readonly LandmarkLayer[],
    temporaryLayer: MapStatusType | null
) {
    const visibleLayers = useMemo(
        () => withTemporaryLayer(landmarkLayers, temporaryLayer),
        [landmarkLayers, temporaryLayer]
    );
    const layerGroups = useMemo<LandmarkGroup[]>(
        () => visibleLayers.map((layer) => {
            const points = [...landmarkCoordinates(layer)];
            return { layer, points, cells: voronoiCells(points) };
        }),
        [visibleLayers]
    );
    const clueBoundaryCells = useMemo<ClueBoundaryCell[]>(
        () => layerGroups.flatMap(({ layer, cells }) =>
            cells.flatMap((cell, index) => cell === null
                ? []
                : [{ key: `clue-${layer}-${index}`, cell }])),
        [layerGroups]
    );
    return { visibleLayers, layerGroups, clueBoundaryCells };
}
