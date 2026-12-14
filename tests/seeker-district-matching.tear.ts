import { choice, expect, test } from "@anomaly/tear/mbt";

import { MapStatus } from "../src/consts/mapLayers";
import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const DISTRICTS = MapStatus.SUPERVISOR_DISTRICTS;

// Known points from the vendored district file. The first two sit about 100 m
// either side of the District 5 / District 6 boundary; the third is in the bay
// beyond every district, and the fourth is inside District 9.
const DISTRICT_5 = { longitude: -122.41577, latitude: 37.77976 };
const DISTRICT_6 = { longitude: -122.41577, latitude: 37.77776 };
const NO_DISTRICT = { longitude: -122.375, latitude: 37.775 };
const DISTRICT_9 = { longitude: -122.418, latitude: 37.752 };

const ACTIONS: SeekerAction[] = [
    // The fixed opening location (-122.4194, 37.7749) lies in District 6.
    { op: "mockLocation", mode: "fixed" },
    { op: "askMatching" },
    { op: "askMatchingCategory", category: DISTRICTS },
    // Geolocation zooms to street level; city districts need the wider view.
    { op: "zoomOut", times: 3 },
    // Browsing either outcome is reversible and records nothing.
    { op: "matchingSelectPreview", answer: "keep" },
    { op: "matchingSelectPreview", answer: "exclude" },
    // Tapping another district chooses it directly, without a distance.
    { op: "matchingTapDistrict", at: DISTRICT_9 },
    { op: "matchingAnswer", answer: "exclude" },
    { op: "undoAnswer" },
    // A point outside every district offers correction and blocks submission.
    { op: "askMatching" },
    { op: "askMatchingCategory", category: DISTRICTS },
    { op: "matchingPickGeo", at: NO_DISTRICT },
    // Correcting the point across a boundary changes the proposed district.
    { op: "matchingPickGeo", at: DISTRICT_6 },
    { op: "matchingTapDistrict", at: DISTRICT_5 },
    { op: "matchingAnswer", answer: "keep" },
    // An unfinished district question survives closing and a reload.
    { op: "askMatching" },
    { op: "askMatchingCategory", category: DISTRICTS },
    { op: "matchingTapDistrict", at: DISTRICT_9 },
    { op: "closePanel" },
    { op: "reload" },
    { op: "openMatchingPrompt" },
    { op: "resumeDraft" },
    { op: "discardMatchingDraft" },
];

type WorldState = {
    fixedAnchor: string | null;
    firstExcludePreview: number | null;
    secondKeepPreview: number | null;
    draftSourceKey: string | null;
};

function roughly(a: number | null, b: number | null, tolerance = 1.1): boolean {
    return a !== null && b !== null && Math.abs(a - b) <= tolerance;
}

function percent(text: string | null): number | null {
    const match = /([\d.]+)%/.exec(text ?? "");
    return match ? Number(match[1]) : null;
}

export default test<SeekerAction, WorldState, { seeker: typeof seeker }>({
    id: "seeker-district-matching",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: () => ({
        fixedAnchor: null,
        firstExcludePreview: null,
        secondKeepPreview: null,
        draftSourceKey: null,
    }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        const matching = world.snapshots.seeker.matching;
        if (action.op === "matchingTapDistrict" && matching === null) {
            world.state.fixedAnchor = null;
        }
        if (action.op === "askMatchingCategory" && matching) {
            world.state.fixedAnchor = matching.anchor;
        }
        if (action.op === "matchingAnswer" && matching) {
            if (action.answer === "exclude" && matching.name === "District 9") {
                world.state.firstExcludePreview = matching.preview?.exclude ?? null;
            }
            if (action.answer === "keep" && matching.name === "District 5") {
                world.state.secondKeepPreview = matching.preview?.keep ?? null;
            }
        }
        if (action.op === "closePanel") {
            const draft = world.snapshots.seeker.draft;
            world.state.draftSourceKey =
                draft?.kind === "matching" ? draft.selection?.sourceKey ?? null : null;
        }
        world.hosts.seeker.send(action);
    },
    check({ step, state, snapshots: { seeker: snapshot } }: {
        step: number;
        state: WorldState;
        snapshots: { seeker: SeekerSnapshot };
    }) {
        if (step === 2) {
            expect(snapshot.panel, "matching-opens-from-ask").toEqual("matching");
            expect(snapshot.clues, "opening-records-nothing").toEqual(0);
            expect(snapshot.matching?.name, "no-category-proposes-nothing").toEqual(null);
        }
        if (step === 3) {
            expect(snapshot.matching?.category, "district-category-selected").toEqual(DISTRICTS);
            expect(snapshot.matching?.isDistrict, "district-mode-is-visible").toEqual(true);
            expect(snapshot.matching?.name, "containing-district-proposed").toEqual("District 6");
            expect(snapshot.matching?.sourceKey, "district-key-is-stable")
                .toEqual("district-6");
            expect(snapshot.matching?.distance, "district-has-no-distance").toEqual(null);
            expect(snapshot.matching?.canAnswer, "containing-district-can-be-answered")
                .toEqual(true);
            expect(snapshot.matching?.preview !== null, "both-outcomes-previewable")
                .toEqual(true);
            expect(snapshot.draft?.kind, "district-draft-saved").toEqual("matching");
            expect(snapshot.clues, "proposal-is-not-a-clue").toEqual(0);
        }
        if (step === 5 || step === 6) {
            const answer = step === 5 ? "keep" : "exclude";
            expect(snapshot.matching?.preview?.selected, "preview-selection-is-reversible")
                .toEqual(answer);
            expect(snapshot.clues, "preview-records-no-clue").toEqual(0);
            expect(snapshot.summary, "preview-shows-no-result").toEqual(null);
        }
        if (step === 7) {
            expect(snapshot.matching?.name, "tapping-a-district-selects-it-directly")
                .toEqual("District 9");
            expect(snapshot.matching?.sourceKey, "override-keeps-the-selected-key")
                .toEqual("district-9");
            expect(snapshot.matching?.overridden, "override-is-visible").toEqual(true);
            expect(snapshot.matching?.distance, "override-still-shows-no-distance").toEqual(null);
            expect(snapshot.matching?.anchor, "override-does-not-move-the-point")
                .toEqual(state.fixedAnchor);
            expect(snapshot.clues, "override-records-no-clue").toEqual(0);
        }
        if (step === 8) {
            expect(snapshot.panel, "different-closes-to-map").toEqual(null);
            expect(snapshot.kinds, "district-clue-recorded").toEqual(["matching"]);
            expect(snapshot.labels, "recorded-clue-names-the-district").toEqual(["District 9"]);
            expect(snapshot.answers, "different-is-an-exclusion").toEqual(["exclude"]);
            expect(snapshot.summary?.answer, "summary-names-different").toEqual("exclude");
            expect(
                roughly(
                    snapshot.summary?.impactPercent ?? null,
                    state.firstExcludePreview === null
                        ? null
                        : 100 - state.firstExcludePreview
                ),
                "impact-matches-the-exclude-preview"
            ).toEqual(true);
            expect(
                snapshot.summary?.remainingPercent ?? null,
                "result-matches-the-map-percentage"
            ).toEqual(percent(snapshot.remainingText));
            expect(snapshot.matchingMetadata[0], "clue-keeps-matching-metadata").toEqual({
                category: DISTRICTS,
                sourceKey: "district-9",
                label: "District 9",
                anchor: state.fixedAnchor
                    ? {
                        longitude: Number(state.fixedAnchor.split(",")[0]),
                        latitude: Number(state.fixedAnchor.split(",")[1]),
                    }
                    : null,
            });
            expect(snapshot.draft, "answered-question-clears-draft").toEqual(null);
        }
        if (step === 9) {
            expect(snapshot.clues, "undo-removes-the-district-answer").toEqual(0);
            expect(snapshot.summary, "undo-clears-the-result").toEqual(null);
            expect(snapshot.remainingText?.startsWith("100%"), "undo-restores-the-area")
                .toEqual(true);
        }
        if (step === 12) {
            expect(snapshot.matching?.name, "no-containing-district-proposes-nothing")
                .toEqual(null);
            expect(snapshot.matching?.sourceKey, "no-containing-district-has-no-key")
                .toEqual(null);
            expect(snapshot.matching?.distance, "no-district-has-no-distance").toEqual(null);
            expect(snapshot.matching?.canAnswer, "submission-is-blocked-until-corrected")
                .toEqual(false);
            expect(snapshot.clues, "empty-proposal-records-nothing").toEqual(0);
        }
        if (step === 13) {
            expect(snapshot.matching?.name, "corrected-point-crosses-the-boundary")
                .toEqual("District 6");
            expect(snapshot.matching?.canAnswer, "corrected-point-can-be-answered")
                .toEqual(true);
        }
        if (step === 14) {
            expect(snapshot.matching?.name, "another-district-can-be-selected")
                .toEqual("District 5");
            expect(snapshot.matching?.overridden, "direct-selection-is-an-override")
                .toEqual(true);
        }
        if (step === 15) {
            expect(snapshot.panel, "same-returns-to-map").toEqual(null);
            expect(snapshot.answers, "same-is-a-keep").toEqual(["keep"]);
            expect(snapshot.labels, "same-names-the-selected-district").toEqual(["District 5"]);
            expect(
                roughly(snapshot.summary?.remainingPercent ?? null, state.secondKeepPreview),
                "same-result-is-the-previewed-share"
            ).toEqual(true);
            expect(
                snapshot.matchingMetadata[0]?.sourceKey,
                "same-clue-keeps-the-district-key"
            ).toEqual("district-5");
            expect(
                snapshot.matchingMetadata[0]?.category,
                "same-clue-keeps-the-category"
            ).toEqual(DISTRICTS);
        }
        if (step === 19) {
            expect(snapshot.panel, "closing-keeps-draft").toEqual(null);
            expect(state.draftSourceKey, "district-selection-is-in-the-draft")
                .toEqual("district-9");
        }
        if (step === 21) {
            expect(snapshot.panel, "draft-offers-a-choice").toEqual("ask");
            expect(
                snapshot.draft?.kind === "matching" && snapshot.draft.category,
                "draft-still-names-the-district-category"
            ).toEqual(DISTRICTS);
        }
        if (step === 22) {
            expect(snapshot.panel, "resume-reopens-matching").toEqual("matching");
            expect(snapshot.matching?.category, "resume-restores-category").toEqual(DISTRICTS);
            expect(snapshot.matching?.name, "resume-restores-the-district").toEqual("District 9");
            expect(snapshot.matching?.sourceKey, "resume-restores-the-selection-key")
                .toEqual("district-9");
            expect(snapshot.matching?.distance, "resumed-district-shows-no-distance").toEqual(null);
            expect(snapshot.matching?.canAnswer, "resumed-district-can-be-answered").toEqual(true);
            expect(snapshot.draft?.kind, "resumed-draft-still-saved").toEqual("matching");
        }
        if (step === 23) {
            expect(snapshot.panel, "discard-closes-question").toEqual(null);
            expect(snapshot.draft, "discard-clears-the-draft").toEqual(null);
            expect(snapshot.clues, "discard-keeps-the-game").toEqual(1);
        }
    },
});
