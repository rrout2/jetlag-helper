import { choice, expect, test } from "@anomaly/tear/mbt";
import { seeker, type SeekerAction } from "./seekerHost";

export default test<SeekerAction, undefined, { seeker: typeof seeker }>({
    id: "seeker-phone",
    maxSteps: 1,
    hosts: { seeker },
    choices() {
        return [choice({ op: "pinOnPhone" } as const)];
    },
    act({ hosts }, action) {
        hosts.seeker.send(action);
    },
    check({ step, snapshots: { seeker: snapshot } }) {
        if (step === 1) {
            expect(snapshot.kinds, "phone-saves-radar").toEqual(["radar"]);
            expect(snapshot.activeClues, "phone-radar-constrains-area").toEqual(1);
            // The phone badge and the painted clue boundary both expose the
            // deducted area; a coincident teal outline can sit under that
            // boundary, so assert the observable area instead of a color.
            expect(snapshot.remainingText?.includes("100%"), "phone-shows-remaining-area")
                .toEqual(false);
            expect(snapshot.remainingFitEnabled, "phone-can-fit-remaining-area").toEqual(true);
            expect(snapshot.clueBoundariesDrawn, "phone-draws-clue-boundary").toEqual(true);
            expect(snapshot.nav.reachable, "phone-nav-stays-reachable").toEqual(true);
        }
    },
});
