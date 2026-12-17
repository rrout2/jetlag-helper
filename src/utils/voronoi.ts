// @ts-expect-error No type declaration
import * as d3 from "d3";
import {
    BOTTOM_RIGHT,
    TOP_LEFT,
    type MapCoordinates,
} from "../consts/coordinates.ts";
import type { CluePoint } from "./clues.ts";
import { inverseMercatorY, mercatorY } from "./mercator.ts";

/**
 * Voronoi cells for one landmark layer, computed from fixed map coordinates so
 * rotating, zooming or panning can never change where a clue boundary sits.
 * The same cells are painted and used for nearest-landmark selection.
 */
export function voronoiCells(points: readonly MapCoordinates[]): (CluePoint[] | null)[] {
    if (points.length === 0) return [];
    const delaunay = d3.Delaunay.from(
        points.map(({ longitude, latitude }) => [longitude, mercatorY(latitude)])
    );
    const voronoi = delaunay.voronoi([
        TOP_LEFT.longitude, mercatorY(TOP_LEFT.latitude),
        BOTTOM_RIGHT.longitude, mercatorY(BOTTOM_RIGHT.latitude),
    ]);
    return points.map((_, index) => {
        const ring = voronoi.cellPolygon(index) as [number, number][] | null;
        return ring?.map(([longitude, y]) => ({
            longitude,
            latitude: inverseMercatorY(y),
        })) ?? null;
    });
}
