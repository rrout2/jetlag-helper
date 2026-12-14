import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { MapStatus } from "../src/consts/mapLayers.ts";
import {
    DEFAULT_DISPLAY_PREFERENCES,
    PREFERENCES_STORAGE_KEY,
    loadDisplayPreferences,
    saveDisplayPreferences,
} from "../src/utils/saveState.ts";
import {
    LANDMARK_COLORS,
    LANDMARK_SHAPES,
    isLandmarkLayer,
    landmarkCoordinates,
    normalizeLandmarkLayers,
    toggleLandmarkLayer,
    withTemporaryLayer,
} from "../src/utils/landmarkLayers.ts";

function useStorage(t: TestContext) {
    const stored = new Map<string, string>();
    const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: {
            getItem: (name: string) => stored.get(name) ?? null,
            setItem: (name: string, value: string) => { stored.set(name, value); },
        },
    });
    t.after(() => {
        if (original) Object.defineProperty(globalThis, "localStorage", original);
        else Reflect.deleteProperty(globalThis, "localStorage");
    });
    return stored;
}

test("landmark layers toggle on and off in a stable order", () => {
    const libraries = MapStatus.LIBRARIES;
    const theaters = MapStatus.THEATERS;

    const both = toggleLandmarkLayer(toggleLandmarkLayer([], libraries), theaters);
    assert.deepEqual(both, [theaters, libraries]);

    assert.deepEqual(toggleLandmarkLayer(both, theaters), [libraries]);
    assert.deepEqual(toggleLandmarkLayer([libraries], libraries), []);
});

test("landmark layer values ignore None, duplicates and unknown categories", () => {
    assert.deepEqual(
        normalizeLandmarkLayers([
            MapStatus.HOSPITALS,
            MapStatus.NONE,
            MapStatus.HOSPITALS,
            "Theaters",
            99,
            -1,
            MapStatus.LIBRARIES,
        ]),
        [MapStatus.HOSPITALS, MapStatus.LIBRARIES]
    );
    assert.deepEqual(normalizeLandmarkLayers(undefined), []);
    assert.equal(isLandmarkLayer(MapStatus.NONE), false);
    assert.equal(isLandmarkLayer(MapStatus.THEATERS), true);
    assert.equal(isLandmarkLayer("2"), false);
});

test("a temporary question layer joins saved choices without duplicating them", () => {
    const saved = [MapStatus.THEATERS, MapStatus.LIBRARIES];

    assert.deepEqual(withTemporaryLayer(saved, MapStatus.LIBRARIES), saved);
    assert.deepEqual(
        withTemporaryLayer(saved, MapStatus.HOSPITALS),
        [MapStatus.THEATERS, MapStatus.HOSPITALS, MapStatus.LIBRARIES]
    );
    assert.deepEqual(withTemporaryLayer(saved, null), saved);
    assert.deepEqual(withTemporaryLayer(saved, MapStatus.NONE), saved);
});

test("every landmark category has a distinct color and symbol", () => {
    const layers = Object.keys(LANDMARK_COLORS).map(Number);
    assert.equal(new Set(layers.map((layer) => LANDMARK_COLORS[layer as keyof typeof LANDMARK_COLORS])).size, layers.length);

    const shapes = new Set(layers.map((layer) => LANDMARK_SHAPES[layer as keyof typeof LANDMARK_SHAPES]));
    assert.ok(shapes.size >= 3, "categories should use several marker shapes");
    assert.equal(landmarkCoordinates(MapStatus.NONE).length, 0);
    for (const layer of layers) {
        if (layer === MapStatus.SUPERVISOR_DISTRICTS) continue;
        assert.ok(landmarkCoordinates(layer as never).length > 0, `layer ${layer} has markers`);
    }
});

test("display preferences save independent layers and boundary visibility", (t) => {
    useStorage(t);
    saveDisplayPreferences({
        ...DEFAULT_DISPLAY_PREFERENCES,
        mapStatus: MapStatus.LIBRARIES,
        landmarkLayers: [MapStatus.THEATERS, MapStatus.LIBRARIES],
        overlayVisible: false,
        clueBoundariesVisible: false,
    });

    const preferences = loadDisplayPreferences();
    assert.ok(preferences);
    assert.deepEqual(preferences.landmarkLayers, [MapStatus.THEATERS, MapStatus.LIBRARIES]);
    assert.equal(preferences.clueBoundariesVisible, false);
    assert.equal(preferences.overlayVisible, false);
    assert.equal(preferences.mapStatus, MapStatus.LIBRARIES);
});

test("legacy single-category preferences seed one landmark layer", (t) => {
    const stored = useStorage(t);
    stored.set(PREFERENCES_STORAGE_KEY, JSON.stringify({
        isDarkMode: false,
        mapStatus: MapStatus.HOSPITALS,
        overlayVisible: true,
    }));

    const preferences = loadDisplayPreferences();
    assert.ok(preferences);
    assert.deepEqual(preferences.landmarkLayers, [MapStatus.HOSPITALS]);
    assert.equal(preferences.clueBoundariesVisible, true);
});

test("saving preferences keeps a non-category mapStatus in sync", (t) => {
    useStorage(t);
    saveDisplayPreferences({
        ...DEFAULT_DISPLAY_PREFERENCES,
        mapStatus: MapStatus.NONE,
        landmarkLayers: [MapStatus.HOSPITALS],
    });

    const preferences = loadDisplayPreferences();
    assert.ok(preferences);
    assert.equal(preferences.mapStatus, MapStatus.NONE);
    assert.deepEqual(preferences.landmarkLayers, [MapStatus.HOSPITALS]);
});
