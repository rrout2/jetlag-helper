import { choice, expect, test } from "@anomaly/tear/mbt";

import { MapStatus } from "../src/consts/mapLayers";
import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const NEAR = { latitude: 37.7799, longitude: -122.4194 };

const ACTIONS: SeekerAction[] = [
    // Display preferences are the only thing a fresh game may inherit.
    { op: "setDarkMode", dark: true },
    { op: "openLayers" },
    { op: "toggleLandmark", category: MapStatus.THEATERS },
    { op: "mockLocation", mode: "fixed" },
    // An answered clue with a deliberately disabled state.
    { op: "addRadar", answer: "keep", radius: { preset: 0.25 } },
    { op: "openClues" },
    { op: "toggleClue", index: 0 },
    // A second question type plus a pending question.
    { op: "askMatchingClue" },
    { op: "savePendingRadar", radius: { preset: 0.5 } },
    // A live walk kept outside the draft slot.
    { op: "askThermometer" },
    { op: "setThermometerTarget", preset: 0.5 },
    { op: "startThermometerWalk" },
    { op: "moveLocation", at: NEAR },
    { op: "closePanel" },
    // A separate unfinished Radar draft beside the walk.
    { op: "openRadarPrompt" },
    { op: "pickRadarAt" },
    { op: "setRadarRadius", preset: 3 },
    { op: "closePanel" },
    { op: "reload" },
    // Archiving keeps every kind of unfinished work.
    { op: "startNewGame" },
    { op: "reload" },
    { op: "restoreArchive", index: 0 },
    { op: "reload" },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-archive-live-state",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act({ hosts }, action) {
        hosts.seeker.send(action);
    },
    check({ step, snapshots: { seeker: snapshot } }: {
        step: number;
        snapshots: { seeker: SeekerSnapshot };
    }) {
        if (step === 3) {
            expect(snapshot.landmarkLayers, "chosen-layer-saved").toEqual([MapStatus.THEATERS]);
        }
        if (step === 7) {
            expect(snapshot.enabled, "answer-can-be-disabled").toEqual([false]);
        }
        if (step === 19) {
            expect(snapshot.clues, "answers-survive-reload").toEqual(2);
            expect(snapshot.enabled, "enabled-states-survive-reload").toEqual([false, true]);
            expect(snapshot.pending.count, "pending-survives-reload").toEqual(1);
            expect(snapshot.pending.kinds, "pending-kind-survives-reload").toEqual(["radar"]);
            expect(snapshot.draft?.kind, "draft-survives-reload").toEqual("radar");
            expect(snapshot.activeWalk !== null, "walk-survives-reload").toEqual(true);
            expect(snapshot.isDarkMode, "dark-mode-survives-reload").toEqual(true);
            expect(snapshot.landmarkLayers, "layers-survive-reload").toEqual([
                MapStatus.THEATERS,
            ]);
        }
        if (step === 20) {
            expect(snapshot.clues, "fresh-game-inherits-no-questions").toEqual(0);
            expect(snapshot.pending.count, "fresh-game-inherits-no-pending").toEqual(0);
            expect(snapshot.draft, "fresh-game-inherits-no-draft").toEqual(null);
            expect(snapshot.activeWalk, "fresh-game-inherits-no-walk").toEqual(null);
            expect(snapshot.isDarkMode, "fresh-game-keeps-dark-mode").toEqual(true);
            expect(snapshot.landmarkLayers, "fresh-game-keeps-layers").toEqual([
                MapStatus.THEATERS,
            ]);
            expect(snapshot.savedArchives.map(({ clueCount }) => clueCount), "work-archived")
                .toEqual([2]);
        }
        if (step === 21) {
            expect(snapshot.clues, "fresh-game-survives-reload").toEqual(0);
            expect(snapshot.activeWalk, "fresh-game-walk-stays-empty").toEqual(null);
            expect(snapshot.savedArchives.length, "archive-survives-reload").toEqual(1);
        }
        if (step === 22) {
            expect(snapshot.clues, "restore-brings-answers").toEqual(2);
            expect(snapshot.enabled, "restore-brings-enabled-states").toEqual([false, true]);
            expect(snapshot.pending.count, "restore-brings-pending").toEqual(1);
            expect(snapshot.draft?.kind, "restore-brings-separate-draft").toEqual("radar");
            expect(snapshot.activeWalk !== null, "restore-brings-live-walk").toEqual(true);
            expect(snapshot.activeWalk?.target, "restore-keeps-walk-target").toEqual("0.5");
            expect(snapshot.isDarkMode, "restore-keeps-display-preferences").toEqual(true);
        }
        if (step === 23) {
            expect(snapshot.clues, "restored-game-survives-reload").toEqual(2);
            expect(snapshot.pending.count, "restored-pending-survives-reload").toEqual(1);
            expect(snapshot.draft?.kind, "restored-draft-survives-reload").toEqual("radar");
            expect(snapshot.activeWalk !== null, "restored-walk-survives-reload").toEqual(true);
        }
    },
});
