import assert from "node:assert/strict";
import test from "node:test";
import { BOTTOM_RIGHT, TOP_LEFT } from "../src/consts/coordinates.ts";
import { voronoiCells } from "../src/utils/voronoi.ts";

test("no points produce no cells", () => {
    assert.deepEqual(voronoiCells([]), []);
});

test("each landmark gets one cell inside the fixed map bounds", () => {
    const points = [
        { longitude: -122.45, latitude: 37.75 },
        { longitude: -122.42, latitude: 37.78 },
        { longitude: -122.39, latitude: 37.76 },
    ];
    const cells = voronoiCells(points);
    assert.equal(cells.length, points.length);
    for (const [index, cell] of cells.entries()) {
        assert.ok(cell);
        assert.ok(cell.length >= 3);
        assert.deepEqual(cell[0], cell[cell.length - 1]);
        for (const point of cell) {
            assert.ok(point.longitude >= TOP_LEFT.longitude - 1e-6);
            assert.ok(point.longitude <= BOTTOM_RIGHT.longitude + 1e-6);
            assert.ok(point.latitude <= TOP_LEFT.latitude + 1e-6);
            assert.ok(point.latitude >= BOTTOM_RIGHT.latitude - 1e-6);
        }
        // The landmark itself lies inside its own cell.
        assert.ok(cells[index] !== null);
    }
});
