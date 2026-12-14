import { choice, expect, test } from "@anomaly/tear/mbt";

import { LANDMARK_LAYERS, MapStatus } from "../src/consts/mapLayers";
import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const HOSPITALS = MapStatus.HOSPITALS;
const FARMERS_MARKETS = MapStatus.FARMERS_MARKETS;
const ALL_CATEGORY_VALUES = LANDMARK_LAYERS.map(({ value }) => value);

type SearchCase = { query: string; expected: number[] };

function expectedCategories(query: string): number[] {
    const needle = query.trim().toLowerCase();
    if (!needle) return ALL_CATEGORY_VALUES;
    return LANDMARK_LAYERS.filter(({ label }) => label.toLowerCase().includes(needle))
        .map(({ value }) => value);
}

const SEARCH_CASES: SearchCase[] = [
    ...LANDMARK_LAYERS.map(({ value, label }) => ({
        query: ` ${label.toUpperCase()} `,
        expected: [value],
    })),
    { query: "farmers markets", expected: [FARMERS_MARKETS] },
    { query: "pArK", expected: [MapStatus.DOG_PARKS] },
    { query: "ar", expected: expectedCategories("ar") },
    { query: "zzzz", expected: [] },
];

const ACTIONS: SeekerAction[] = [
    { op: "mockLocation", mode: "fixed" },
    { op: "askMatching" },
    { op: "askMatchingCategory", category: HOSPITALS },
    { op: "matchingSelectPreview", answer: "exclude" },
    ...SEARCH_CASES.map(({ query }) => ({ op: "matchingSearch", query }) as const),
    { op: "matchingClearSearch" },
    { op: "matchingSearch", query: "farmers" },
    { op: "askMatchingCategory", category: FARMERS_MARKETS },
    { op: "matchingClearSearch" },
    { op: "phoneNav" },
    { op: "matchingSearch", query: "farmers markets" },
    { op: "matchingClearSearch" },
];

const STEP = {
    selectFarmers: 7 + SEARCH_CASES.length,
    clearAfterFarmers: 8 + SEARCH_CASES.length,
    phoneSearchFarmers: 10 + SEARCH_CASES.length,
    phoneClear: 11 + SEARCH_CASES.length,
};

export default test<SeekerAction, WorldState, { seeker: typeof seeker }>({
    id: "seeker-category-search",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: () => ({ baseline: null }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        const matching = world.snapshots.seeker.matching;
        if (action.op === "matchingSearch" && world.state.baseline === null && matching) {
            world.state.baseline = {
                category: matching.category,
                name: matching.name,
                anchor: matching.anchor,
                overridden: matching.overridden,
                sourceKey: matching.sourceKey,
                previewKeep: matching.preview?.keep ?? null,
                previewExclude: matching.preview?.exclude ?? null,
                previewSelected: matching.preview?.selected ?? null,
            };
        }
        if (action.op === "askMatchingCategory" && world.state.baseline !== null) {
            world.state.baseline = null;
        }
        world.hosts.seeker.send(action);
    },
    check({ step, state, snapshots: { seeker: snapshot } }: {
        step: number;
        state: WorldState;
        snapshots: { seeker: SeekerSnapshot };
    }) {
        const action = ACTIONS[step - 1];
        if (step === 2) {
            expect(snapshot.panel, "matching-opens").toEqual("matching");
            const search = snapshot.matching?.search;
            expect(search?.present, "search-input-rendered").toEqual(true);
            expect(search?.accessibleName, "search-input-has-label").toEqual("Search categories");
            expect(search?.inputType, "search-input-is-search-field").toEqual("search");
            expect(search?.statusRole, "search-status-is-live-region").toEqual("status");
            expect(search?.statusLive, "search-status-is-polite").toEqual("polite");
            expect(search?.query, "search-starts-empty").toEqual("");
            expect(search?.visibleCategories, "all-ten-categories-initially")
                .toEqual(ALL_CATEGORY_VALUES);
            expect(search?.clearPresent, "clear-hidden-when-empty").toEqual(false);
            expect((search?.inputHeight ?? 0) > 0, "search-input-has-height").toEqual(true);
            expect(search?.inputReachable, "search-input-reachable").toEqual(true);
        }
        if (step === 3) {
            expect(snapshot.matching?.category, "category-selected-for-baseline").toEqual(HOSPITALS);
            expect(snapshot.matching?.name !== null, "baseline-proposes-landmark").toEqual(true);
            expect(snapshot.matching?.anchor !== null, "baseline-has-anchor").toEqual(true);
            expect(snapshot.matching?.preview !== null, "baseline-has-preview").toEqual(true);
        }
        if (step === 4) {
            expect(snapshot.matching?.preview?.selected, "baseline-preview-selected").toEqual("exclude");
        }
        if (action?.op === "matchingSearch") {
            const expected = expectedCategories(action.query);
            const search = snapshot.matching?.search;
            expect(search?.query, "search-shows-typed-query").toEqual(action.query);
            expect(search?.visibleCategories, "search-filters-categories-live").toEqual(expected);
            expect(search?.noMatches, "search-announces-no-matches").toEqual(expected.length === 0);
            expect(
                (search?.statusText ?? "").toLowerCase().includes("no categories match"),
                "search-no-match-message-matches-visible-results"
            ).toEqual(expected.length === 0);
            expect(search?.clearPresent, "clear-visible-while-filtering").toEqual(true);
            if (state.baseline !== null) expectPreserved(snapshot, state.baseline);
            if (snapshot.viewport.width === 390) {
                expect((search?.inputHeight ?? 0) >= 40, "phone-search-touch-target")
                    .toEqual(true);
                expect((search?.clearHeight ?? 0) >= 40, "phone-clear-touch-target")
                    .toEqual(true);
                expect(search?.inputReachable, "phone-search-visible-and-uncovered")
                    .toEqual(true);
            }
        }
        if (action?.op === "matchingClearSearch") {
            const search = snapshot.matching?.search;
            expect(search?.query, "clear-empties-query").toEqual("");
            expect(search?.visibleCategories, "clear-restores-all-categories")
                .toEqual(ALL_CATEGORY_VALUES);
            expect(search?.clearPresent, "clear-hides-after-clearing").toEqual(false);
            expect(search?.noMatches, "clear-removes-no-matches-state").toEqual(false);
            if (state.baseline !== null) expectPreserved(snapshot, state.baseline);
        }
        if (step === STEP.selectFarmers) {
            expect(snapshot.matching?.category, "filtered-farmers-category-selected")
                .toEqual(FARMERS_MARKETS);
            expect(snapshot.matching?.search.query, "selecting-keeps-search-query")
                .toEqual("farmers");
            expect(snapshot.matching?.preview !== null, "farmers-category-has-preview")
                .toEqual(true);
        }
        if (step === STEP.clearAfterFarmers) {
            expect(snapshot.matching?.category, "clear-keeps-farmers-selection")
                .toEqual(FARMERS_MARKETS);
            expect(snapshot.matching?.search.visibleCategories, "farmers-selection-clear-shows-all")
                .toEqual(ALL_CATEGORY_VALUES);
        }
        if (step === STEP.phoneSearchFarmers) {
            expect(snapshot.matching?.category, "phone-search-keeps-farmers-selection")
                .toEqual(FARMERS_MARKETS);
        }
        if (step === STEP.phoneClear) {
            expect(snapshot.matching?.category, "phone-clear-keeps-category")
                .toEqual(FARMERS_MARKETS);
            expect(snapshot.matching?.search.visibleCategories, "phone-clear-shows-all")
                .toEqual(ALL_CATEGORY_VALUES);
        }
    },
});

type Baseline = {
    category: number | null;
    name: string | null;
    anchor: string | null;
    overridden: boolean;
    sourceKey: string | null;
    previewKeep: number | null;
    previewExclude: number | null;
    previewSelected: string | null;
};

type WorldState = {
    baseline: Baseline | null;
};

function expectPreserved(snapshot: SeekerSnapshot, baseline: Baseline) {
    expect(snapshot.matching?.category, "filter-keeps-category").toEqual(baseline.category);
    expect(snapshot.matching?.name, "filter-keeps-proposal").toEqual(baseline.name);
    expect(snapshot.matching?.anchor, "filter-keeps-anchor").toEqual(baseline.anchor);
    expect(snapshot.matching?.overridden, "filter-keeps-override").toEqual(baseline.overridden);
    expect(snapshot.matching?.sourceKey, "filter-keeps-source-key").toEqual(baseline.sourceKey);
    expect(snapshot.matching?.preview?.keep, "filter-keeps-keep-preview")
        .toEqual(baseline.previewKeep);
    expect(snapshot.matching?.preview?.exclude, "filter-keeps-exclude-preview")
        .toEqual(baseline.previewExclude);
    expect(snapshot.matching?.preview?.selected, "filter-keeps-preview-answer")
        .toEqual(baseline.previewSelected);
    expect(snapshot.draft?.kind, "filter-keeps-draft").toEqual("matching");
    expect(snapshot.clues, "filter-records-no-clue").toEqual(0);
}
