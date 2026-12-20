import { choice, expect, test } from "@anomaly/tear/mbt";

import { MapStatus } from "../src/consts/mapLayers";
import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const HOSPITALS = MapStatus.HOSPITALS;
const LIBRARIES = MapStatus.LIBRARIES;

const ACTIONS: SeekerAction[] = [
    // A fixed opening location proposes the nearest hospital without a tap.
    { op: "mockLocation", mode: "fixed" },
    { op: "askMatching" },
    { op: "askMatchingCategory", category: HOSPITALS },
    // Moving the search point intentionally recalculates the proposal.
    { op: "matchingPickAt", at: { x: 620, y: 480 } },
    // Tapping another marker overrides it; Use nearest restores the proposal.
    { op: "matchingOverride", category: HOSPITALS, name: "" },
    { op: "matchingUseNearest" },
    // Browsing both outcomes is reversible and records nothing.
    { op: "matchingSelectPreview", answer: "keep" },
    { op: "matchingSelectPreview", answer: "exclude" },
    // Record No, different; the panel closes to the map with impact and Undo.
    { op: "matchingAnswer", answer: "exclude" },
    { op: "undoAnswer" },
    // A second category records Yes, same after the undo.
    { op: "askMatching" },
    { op: "askMatchingCategory", category: LIBRARIES },
    { op: "matchingAnswer", answer: "keep" },
    { op: "openClues" },
    // An unfinished question survives closing and a reload, selection included.
    { op: "askMatching" },
    { op: "askMatchingCategory", category: HOSPITALS },
    { op: "matchingPickAt", at: { x: 520, y: 420 } },
    { op: "closePanel" },
    { op: "reload" },
    { op: "openMatchingPrompt" },
    { op: "resumeDraft" },
    { op: "discardMatchingDraft" },
];

type WorldState = {
    fixedAnchor: string | null;
    nearest: string | null;
    excludePreview: number | null;
    keepPreview: number | null;
    draftAnchor: string | null;
};

function roughly(a: number | null, b: number | null, tolerance = 1.1): boolean {
    return a !== null && b !== null && Math.abs(a - b) <= tolerance;
}

function percent(text: string | null): number | null {
    const match = /([\d.]+)%/.exec(text ?? "");
    return match ? Number(match[1]) : null;
}

export default test<SeekerAction, WorldState, { seeker: typeof seeker }>({
    id: "seeker-landmark-matching",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: () => ({
        fixedAnchor: null,
        nearest: null,
        excludePreview: null,
        keepPreview: null,
        draftAnchor: null,
    }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        const matching = world.snapshots.seeker.matching;
        if (action.op === "askMatchingCategory" && matching) {
            world.state.fixedAnchor = matching.anchor;
        }
        if (action.op === "matchingPickAt") {
            world.state.nearest = matching?.name ?? null;
        }
        if (action.op === "matchingAnswer") {
            if (action.answer === "exclude") {
                world.state.excludePreview = matching?.preview?.exclude ?? null;
            } else {
                world.state.keepPreview = matching?.preview?.keep ?? null;
            }
        }
        if (action.op === "closePanel") {
            const draft = world.snapshots.seeker.draft;
            world.state.draftAnchor = draft?.kind === "matching" ? draft.anchor &&
                `${draft.anchor.longitude},${draft.anchor.latitude}` : null;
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
            expect(snapshot.draft?.kind, "captured-point-opens-a-draft").toEqual("matching");
            expect(snapshot.matching?.name, "no-category-proposes-nothing").toEqual(null);
        }
        if (step === 3) {
            expect(snapshot.matching?.category, "category-selected").toEqual(HOSPITALS);
            expect(snapshot.matching?.name !== null, "opening-location-proposes-nearest")
                .toEqual(true);
            expect(snapshot.matching?.preview !== null, "both-outcomes-previewable")
                .toEqual(true);
            expect(snapshot.matching?.canAnswer, "proposal-can-be-answered").toEqual(true);
            expect(snapshot.draft?.kind, "matching-draft-saved").toEqual("matching");
            expect(snapshot.clues, "proposal-is-not-a-clue").toEqual(0);
        }
        if (step === 4) {
            expect(
                snapshot.matching?.anchor !== null &&
                    snapshot.matching?.anchor !== state.fixedAnchor,
                "manual-point-moves-the-proposal"
            ).toEqual(true);
            expect(snapshot.matching?.name !== null, "proposal-recalculated").toEqual(true);
            expect(snapshot.matching?.distance?.includes("mi"), "distance-in-miles")
                .toEqual(true);
        }
        if (step === 5) {
            expect(
                snapshot.matching?.name !== null &&
                    snapshot.matching?.name !== state.nearest,
                "marker-overrides-the-nearest"
            ).toEqual(true);
            expect(snapshot.matching?.overridden, "override-is-visible").toEqual(true);
        }
        if (step === 6) {
            expect(snapshot.matching?.overridden, "use-nearest-clears-override").toEqual(false);
            expect(snapshot.matching?.name, "use-nearest-restores-proposal").toEqual(state.nearest);
        }
        if (step === 7 || step === 8) {
            const answer = step === 7 ? "keep" : "exclude";
            expect(snapshot.matching?.preview?.selected, "preview-selection-is-reversible")
                .toEqual(answer);
            expect(snapshot.clues, "preview-records-no-clue").toEqual(0);
            expect(snapshot.summary, "preview-shows-no-result").toEqual(null);
            expect(
                roughly(
                    (snapshot.matching?.preview?.keep ?? 0) +
                        (snapshot.matching?.preview?.exclude ?? 0),
                    100
                ),
                "outcome-shares-cover-the-current-area"
            ).toEqual(true);
        }
        if (step === 9) {
            expect(snapshot.panel, "different-closes-to-map").toEqual(null);
            expect(snapshot.answers, "different-is-an-exclusion").toEqual(["exclude"]);
            expect(snapshot.kinds, "matching-clue-recorded").toEqual(["matching"]);
            expect(snapshot.summary?.answer, "summary-names-different").toEqual("exclude");
            expect(
                roughly(
                    snapshot.summary?.impactPercent ?? null,
                    state.excludePreview === null ? null : 100 - state.excludePreview
                ),
                "impact-matches-the-exclude-preview"
            ).toEqual(true);
            expect(
                snapshot.summary?.remainingPercent ?? null,
                "result-matches-the-map-percentage"
            ).toEqual(percent(snapshot.remainingText));
            expect(snapshot.draft, "answered-question-clears-draft").toEqual(null);
        }
        if (step === 10) {
            expect(snapshot.clues, "undo-removes-the-answer").toEqual(0);
            expect(snapshot.summary, "undo-clears-the-result").toEqual(null);
            expect(snapshot.remainingText?.startsWith("100%"), "undo-restores-the-area")
                .toEqual(true);
        }
        if (step === 12) {
            expect(snapshot.matching?.category, "second-category-selected").toEqual(LIBRARIES);
            expect(snapshot.matching?.name !== null, "library-proposed").toEqual(true);
        }
        if (step === 13) {
            expect(snapshot.panel, "same-returns-to-map").toEqual(null);
            expect(snapshot.answers, "same-is-a-keep").toEqual(["keep"]);
            expect(
                roughly(snapshot.summary?.remainingPercent ?? null, state.keepPreview),
                "same-result-is-the-previewed-share"
            ).toEqual(true);
            expect(snapshot.summary?.answer, "summary-names-same").toEqual("keep");
        }
        if (step === 14) {
            expect(snapshot.panel, "clue-log-open").toEqual("clues");
            expect(snapshot.rows.map(({ answer }) => answer), "answer-appears-in-log")
                .toEqual(["Keep"]);
        }
        if (step === 17) {
            expect(snapshot.matching?.anchor !== null, "unfinished-question-has-a-point")
                .toEqual(true);
            expect(snapshot.draft?.kind, "unfinished-question-in-draft").toEqual("matching");
        }
        if (step === 18) {
            expect(snapshot.panel, "closing-keeps-draft").toEqual(null);
            expect(snapshot.draft?.kind, "draft-survives-close").toEqual("matching");
        }
        if (step === 20) {
            expect(snapshot.panel, "draft-offers-a-choice").toEqual("ask");
            expect(
                Boolean(snapshot.draft?.kind === "matching"),
                "draft-still-matching-after-reload"
            ).toEqual(true);
        }
        if (step === 21) {
            expect(snapshot.panel, "resume-reopens-matching").toEqual("matching");
            expect(snapshot.matching?.category, "resume-restores-category").toEqual(HOSPITALS);
            expect(snapshot.matching?.anchor, "resume-restores-search-point")
                .toEqual(state.draftAnchor);
            expect(snapshot.matching?.name !== null, "resume-restores-selection").toEqual(true);
            expect(snapshot.draft?.kind, "resumed-draft-still-saved").toEqual("matching");
        }
        if (step === 22) {
            expect(snapshot.panel, "discard-closes-question").toEqual(null);
            expect(snapshot.draft, "discard-clears-the-draft").toEqual(null);
            expect(snapshot.clues, "discard-keeps-the-game").toEqual(1);
        }
    },
});
