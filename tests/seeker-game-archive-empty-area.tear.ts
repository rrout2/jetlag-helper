import { choice, expect, test } from "@anomaly/tear/mbt";

import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    { op: "dismissAskHint" },
    // Two "yes, inside" answers far apart leave no possible area.
    { op: "addRadar", answer: "keep", radius: { preset: 1 }, at: { x: 450, y: 120 } },
    { op: "addRadar", answer: "keep", radius: { preset: 1 }, at: { x: 700, y: 480 } },
    // An unfinished question belongs to the archived game too.
    { op: "pickRadarAt" },
    { op: "startNewGame" },
    { op: "openSettings" },
    { op: "viewArchive", index: 0 },
    { op: "restoreArchive", index: 0 },
    { op: "openAsk" },
    { op: "openSettings" },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-game-archive-empty-area",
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
        snapshots: { SeekerSnapshot };
    }) {
        if (step === 2 || step === 3) {
            expect(snapshot.clues, "answer-recorded").toEqual(step - 1);
        }
        if (step === 3) {
            expect(snapshot.conflict, "no-area-conflict").toEqual(true);
            expect(snapshot.remainingText?.includes("No possible area"),
                "conflict-is-visible").toEqual(true);
        }
        if (step === 4) {
            expect(snapshot.draft?.kind, "draft-open-before-archive").toEqual("radar");
        }
        if (step === 5) {
            expect(snapshot.clues, "fresh-game-clears-empty-game").toEqual(0);
            expect(snapshot.draft, "fresh-game-clears-draft").toEqual(null);
            expect(snapshot.savedArchives.map(({ remainingFraction }) => remainingFraction),
                "zero-area-archived-as-zero").toEqual([0]);
        }
        if (step === 6) {
            expect(snapshot.archives.length, "zero-area-archive-listed").toEqual(1);
            expect(snapshot.archives[0].clueCount, "zero-area-clue-count").toEqual(2);
            expect(snapshot.archives[0].remaining?.startsWith("0.0% left"),
                "zero-area-shown-as-zero").toEqual(true);
            // The archive must say this is a conflict, not a tiny remaining area.
            expect(snapshot.archives[0].remainingConflict, "zero-area-archive-is-a-conflict")
                .toEqual(true);
            expect(snapshot.archives[0].remaining?.includes("no possible area"),
                "zero-area-conflict-is-named").toEqual(true);
        }
        if (step === 7) {
            expect(snapshot.archives[0].details?.includes("Radar"), "zero-area-viewable")
                .toEqual(true);
            expect(snapshot.clues, "viewing-zero-area-keeps-active-game").toEqual(0);
        }
        if (step === 8) {
            expect(snapshot.clues, "zero-area-game-restored").toEqual(2);
            expect(snapshot.draft?.kind, "archived-draft-restored").toEqual("radar");
            expect(snapshot.remainingText?.includes("No possible area"),
                "restored-conflict-visible").toEqual(true);
            expect(snapshot.savedArchives, "empty-fresh-game-not-archived").toEqual([]);
        }
        if (step === 9) {
            expect(snapshot.draftBanner, "restored-draft-banner-visible").toEqual(true);
            expect(snapshot.panel, "ask-open-after-restore").toEqual("ask");
        }
        if (step === 10) {
            expect(snapshot.settingsGroups.game, "settings-open-after-zero-restore").toEqual(true);
            expect(snapshot.archives, "restored-archive-consumed").toEqual([]);
        }
    },
});
