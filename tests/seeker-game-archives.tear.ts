import { choice, expect, test } from "@anomaly/tear/mbt";

import { MapStatus } from "../src/consts/mapLayers";
import {
    seeker,
    type SeekerAction,
    type SeekerSnapshot,
} from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    // Display preferences that a fresh game must keep.
    { op: "setDarkMode", dark: true },
    { op: "toggleLandmark", category: MapStatus.THEATERS },
    // Game A: two answered questions.
    { op: "addRadar", answer: "keep", radius: { preset: 1 } },
    { op: "addRadar", answer: "exclude", radius: { custom: "2" } },
    { op: "openSettings" },
    // Game B starts fresh but keeps preferences.
    { op: "startNewGame" },
    { op: "reload" },
    { op: "addRadar", answer: "keep", radius: { preset: 1 } },
    // Browse the archived game without touching the active one.
    { op: "viewArchive", index: 0 },
    // Restoring swaps games and preserves the displaced one.
    { op: "restoreArchive", index: 0 },
    { op: "reload" },
    { op: "openSettings" },
    { op: "deleteArchive", index: 0 },
    { op: "clearLocalData" },
];

const DATE_TEXT = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

type WorldState = { gameARemaining: number };

export default test<SeekerAction, WorldState, { seeker: typeof seeker }>({
    id: "seeker-game-archives",
    maxSteps: ACTIONS.length,
    hosts: { seeker },
    state: () => ({ gameARemaining: 0 }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        if (action.op === "openSettings") {
            world.state.gameARemaining = Number(
                (world.snapshots.seeker.remainingText ?? "").match(/[\d.]+/)?.[0] ?? 0
            );
        }
        world.hosts.seeker.send(action);
    },
    check({ step, state, snapshots: { seeker: snapshot } }: {
        step: number;
        state: WorldState;
        snapshots: { SeekerSnapshot };
    }) {
        if (step === 1) {
            expect(snapshot.isDarkMode, "dark-mode-saved").toEqual(true);
        }
        if (step === 2) {
            expect(snapshot.landmarkLayers, "map-layer-saved").toEqual([MapStatus.THEATERS]);
        }
        if (step === 5) {
            expect(snapshot.settingsGroups, "settings-has-three-groups").toEqual({
                appearance: true,
                game: true,
                data: true,
            });
            expect(snapshot.savedArchives, "no-archive-before-starting-new").toEqual([]);
        }
        if (step === 6) {
            expect(snapshot.clues, "fresh-game-has-no-questions").toEqual(0);
            expect(snapshot.remainingText?.startsWith("100%"), "fresh-game-is-100-percent")
                .toEqual(true);
            expect(snapshot.isDarkMode, "fresh-game-keeps-dark-mode").toEqual(true);
            expect(snapshot.landmarkLayers, "fresh-game-keeps-map-layer").toEqual([MapStatus.THEATERS]);
            expect(snapshot.savedArchives.map(({ clueCount }) => clueCount), "old-game-archived")
                .toEqual([2]);
            expect(
                Math.abs((snapshot.savedArchives[0].remainingFraction ?? 0) -
                    state.gameARemaining / 100) < 0.02,
                "archive-keeps-final-area"
            ).toEqual(true);
        }
        if (step === 7) {
            expect(snapshot.clues, "fresh-game-survives-reload").toEqual(0);
            expect(snapshot.savedArchives.length, "archive-survives-reload").toEqual(1);
            expect(snapshot.isDarkMode, "preferences-survive-reload").toEqual(true);
            expect(snapshot.landmarkLayers, "map-layer-survives-reload").toEqual([MapStatus.THEATERS]);
        }
        if (step === 8) {
            expect(snapshot.clues, "new-game-has-its-own-question").toEqual(1);
        }
        if (step === 9) {
            expect(snapshot.archives.length, "archive-listed").toEqual(1);
            expect(snapshot.archives[0].clueCount, "archive-shows-clue-count").toEqual(2);
            expect(
                /^\d+(\.\d)?% left( · no possible area)?$/.test(
                    snapshot.archives[0].remaining ?? ""
                ),
                "archive-shows-final-area"
            ).toEqual(true);
            expect(DATE_TEXT.test(snapshot.archives[0].date ?? ""), "archive-shows-date")
                .toEqual(true);
            expect(
                typeof snapshot.archives[0].details === "string" &&
                    snapshot.archives[0].details.length > 0,
                "archive-can-be-viewed"
            ).toEqual(true);
            expect(snapshot.clues, "viewing-keeps-active-game").toEqual(1);
        }
        if (step === 10) {
            expect(snapshot.clues, "restore-brings-archived-questions").toEqual(2);
            expect(snapshot.savedArchives.map(({ clueCount }) => clueCount),
                "restore-preserves-displaced-game").toEqual([1]);
            expect(snapshot.isDarkMode, "restore-keeps-preferences").toEqual(true);
            expect(snapshot.landmarkLayers, "restore-keeps-map-layer").toEqual([MapStatus.THEATERS]);
        }
        if (step === 11) {
            expect(snapshot.clues, "restored-game-survives-reload").toEqual(2);
            expect(snapshot.savedArchives.map(({ clueCount }) => clueCount),
                "displaced-archive-survives-reload").toEqual([1]);
        }
        if (step === 12) {
            expect(snapshot.settingsGroups.game, "settings-open-after-reload").toEqual(true);
            expect(snapshot.archives.map(({ clueCount }) => clueCount),
                "displaced-game-listed").toEqual([1]);
        }
        if (step === 13) {
            expect(snapshot.savedArchives, "archive-deleted-independently").toEqual([]);
            expect(snapshot.clues, "deleting-archive-keeps-active-game").toEqual(2);
            expect(snapshot.settingsGroups.game, "settings-still-open").toEqual(true);
        }
        if (step === 14) {
            expect(snapshot.clues, "clear-removes-active-game").toEqual(0);
            expect(snapshot.savedArchives, "clear-removes-archives").toEqual([]);
            expect(snapshot.remainingText?.startsWith("100%"), "clear-shows-fresh-area")
                .toEqual(true);
            expect(snapshot.isDarkMode, "clear-restores-default-dark-mode").toEqual(false);
            expect(snapshot.landmarkLayers, "clear-restores-default-layers").toEqual([]);
            expect(snapshot.overlayVisible, "clear-restores-default-overlay").toEqual(true);
        }
    },
});
