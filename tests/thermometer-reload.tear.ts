import { choice, expect, test } from "@anomaly/tear/mbt";
import { thermometer, type ThermometerAction } from "./thermometerHost";

export default test<ThermometerAction, undefined, { thermometer: typeof thermometer }>({
    id: "thermometer-reload",
    maxSteps: 10,
    hosts: { thermometer },
    choices({ snapshots: { thermometer: snapshot } }) {
        if (snapshot.markers === 0) return [choice({ op: "place" })];
        if (snapshot.eliminated === 0) return [choice({ op: "eliminate" })];
        if (snapshot.markers === 2) return [choice({ op: "reload" }), choice({ op: "place" })];
        return [choice({ op: "reload" })];
    },
    act({ hosts }, action) {
        hosts.thermometer.send(action);
    },
    reply(_world, sent, reply) {
        if (sent.action.op === "place") {
            expect(reply, "fresh-endpoint-can-be-eliminated").toEqual("Eliminate");
        }
    },
});
