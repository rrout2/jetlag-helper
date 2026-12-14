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
            expect(snapshot.remainingOverlay, "phone-renders-search-area").toEqual(true);
        }
    },
});
