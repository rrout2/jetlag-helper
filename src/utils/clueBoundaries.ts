import type { FeatureCollection, LineString, Position } from "geojson";

import { clueArea, type Area, type Clue } from "./clues.ts";

export type ClueBoundaryProperties = {
    clueId: string;
    kind: Clue["kind"];
    enabled: boolean;
};

export type ClueBoundaryCollection = FeatureCollection<
    LineString,
    ClueBoundaryProperties
>;

function polygonRings(area: Area): Position[][] {
    return area.type === "Polygon"
        ? area.coordinates
        : area.coordinates.flatMap((polygon) => polygon);
}

/**
 * The painted outline for every recorded clue. Rings stay closed so the map
 * draws the same boundary the deduction used, and every ring carries the clue
 * id that a map tap resolves back to.
 */
export function buildClueBoundaries(
    clues: readonly Clue[],
    playableArea: Area
): ClueBoundaryCollection {
    return {
        type: "FeatureCollection",
        features: clues.flatMap((clue) => {
            const area = clueArea(clue, playableArea);
            return polygonRings(area).map((ring): {
                type: "Feature";
                properties: ClueBoundaryProperties;
                geometry: LineString;
            } => ({
                type: "Feature",
                properties: {
                    clueId: clue.id,
                    kind: clue.kind,
                    enabled: clue.enabled,
                },
                geometry: {
                    type: "LineString",
                    coordinates: ring as Position[],
                },
            }));
        }),
    };
}
