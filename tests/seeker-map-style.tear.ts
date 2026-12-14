import { choice, expect, test } from "@anomaly/tear/mbt";

import { DEFAULT_MAP_STYLE } from "../src/utils/mapStyles";
import { seeker, type SeekerAction, type SeekerSnapshot } from "./seekerHost";

const ACTIONS: SeekerAction[] = [
    // Dark mode does not choose the basemap any more.
    { op: "setDarkMode", dark: true },
    { op: "setMapStyle", style: "satellite" },
    { op: "reload" },
    // A fresh game keeps display preferences.
    { op: "startNewGame" },
    // Clearing local data restores the defaults.
    { op: "clearLocalData" },
];

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-map-style",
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
        if (step === 1) {
            expect(snapshot.isDarkMode, "dark-mode-applies").toEqual(true);
            expect(snapshot.mapStyle, "dark-mode-keeps-default-map").toEqual(DEFAULT_MAP_STYLE);
        }
        if (step === 2) {
            expect(snapshot.mapStyle, "map-style-saved").toEqual("satellite");
            expect(snapshot.mapStyleApplied, "map-style-applied").toEqual("satellite");
            expect(snapshot.isDarkMode, "map-style-leaves-dark-mode").toEqual(true);
        }
        if (step === 3) {
            expect(snapshot.mapStyle, "map-style-survives-reload").toEqual("satellite");
            expect(snapshot.mapStyleApplied, "applied-style-survives-reload")
                .toEqual("satellite");
        }
        if (step === 4) {
            expect(snapshot.clues, "fresh-game-has-no-questions").toEqual(0);
            expect(snapshot.mapStyle, "fresh-game-keeps-map-style").toEqual("satellite");
            expect(snapshot.isDarkMode, "fresh-game-keeps-dark-mode").toEqual(true);
        }
        if (step === 5) {
            expect(snapshot.clues, "clear-removes-the-game").toEqual(0);
            expect(snapshot.mapStyle, "clear-restores-default-map").toEqual(DEFAULT_MAP_STYLE);
            expect(snapshot.isDarkMode, "clear-restores-light-mode").toEqual(false);
        }
    },
});
