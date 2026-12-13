import { choice, expect, test } from "@anomaly/tear/mbt";
import { thermometer, type ThermometerAction } from "./thermometerHost";

export default test<ThermometerAction, undefined, { thermometer: typeof thermometer }>({
    id: "thermometer-removal",
    maxSteps: 10,
    hosts: { thermometer },
    choices({ snapshots: { thermometer: snapshot } }) {
        if (snapshot.markers === 0) return [choice({ op: "place" })];
        if (snapshot.eliminated > 0) return [choice({ op: "remove" })];
        return [
            choice({ op: "eliminate" }),
            choice({ op: "remove" }),
            choice({ op: "eliminate", others: true }),
        ];
    },
    act({ hosts }, action) {
        hosts.thermometer.send(action);
    },
    check({ snapshots: { thermometer: snapshot } }) {
        if (snapshot.markers === 0) {
            expect(snapshot.eliminated, "no-elimination-without-a-pair").toEqual(0);
        }
    },
});
