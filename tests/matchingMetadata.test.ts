import assert from "node:assert/strict";
import test from "node:test";

import { MapStatus } from "../src/consts/mapLayers.ts";
import {
    createMatchingMetadata,
    isMatchingMetadata,
} from "../src/utils/matchingMetadata.ts";

const ANCHOR = { longitude: -122.4194, latitude: 37.7749 };

test("matching metadata carries the category, selection and captured point", () => {
    const metadata = createMatchingMetadata({
        category: MapStatus.SUPERVISOR_DISTRICTS,
        sourceKey: "district-9",
        label: "District 9",
        anchor: ANCHOR,
    });

    assert.deepEqual(metadata, {
        category: MapStatus.SUPERVISOR_DISTRICTS,
        sourceKey: "district-9",
        label: "District 9",
        anchor: ANCHOR,
    });
    assert.equal(isMatchingMetadata(metadata), true);
    assert.notEqual(metadata.anchor, ANCHOR);
});

test("a matching question with no captured point still keeps its selection", () => {
    const metadata = createMatchingMetadata({
        category: MapStatus.HOSPITALS,
        sourceKey: "landmark:6:-122.4:37.7",
        label: "General Hospital",
        anchor: null,
    });

    assert.equal(metadata.anchor, null);
    assert.equal(isMatchingMetadata(metadata), true);
});

test("matching metadata records a captured revision without claiming one for legacy saves", () => {
    const withRevision = createMatchingMetadata({
        category: MapStatus.HOSPITALS,
        sourceKey: "landmark:6:-122.4:37.7",
        label: "General Hospital",
        anchor: null,
        revision: "hospitals-r2",
    });
    assert.equal(withRevision.revision, "hospitals-r2");
    assert.equal(isMatchingMetadata(withRevision), true);

    const unknown = createMatchingMetadata({
        category: MapStatus.HOSPITALS,
        sourceKey: "landmark:6:-122.4:37.7",
        label: "General Hospital",
        anchor: null,
        revision: null,
    });
    assert.equal(unknown.revision, null);
    assert.equal(isMatchingMetadata(unknown), true);
    assert.equal(isMatchingMetadata({ ...withRevision, revision: "  " }), false);
    assert.equal(isMatchingMetadata({ ...withRevision, revision: 4 }), false);
});

test("malformed matching metadata is rejected instead of half-restoring", () => {
    const valid = {
        category: MapStatus.SUPERVISOR_DISTRICTS,
        sourceKey: "district-9",
        label: "District 9",
        anchor: ANCHOR,
    };

    assert.equal(isMatchingMetadata(valid), true);
    assert.equal(isMatchingMetadata({ ...valid, category: "districts" }), false);
    assert.equal(isMatchingMetadata({ ...valid, category: MapStatus.NONE }), false);
    assert.equal(isMatchingMetadata({ ...valid, sourceKey: 9 }), false);
    assert.equal(isMatchingMetadata({ ...valid, label: null }), false);
    assert.equal(
        isMatchingMetadata({ ...valid, anchor: { longitude: "west", latitude: 37.7 } }),
        false
    );
    assert.equal(isMatchingMetadata(null), false);
    assert.equal(isMatchingMetadata("district-9"), false);
});
