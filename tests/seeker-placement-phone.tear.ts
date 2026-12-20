import { choice, expect, test } from "@anomaly/tear/mbt";

import { MapStatus } from "../src/consts/mapLayers";
import {
    placement,
    type PlacementAction,
    type PlacementKind,
    type PlacementSnapshot,
} from "./placementHost";

const HOSPITALS = MapStatus.HOSPITALS;

const ACTIONS: PlacementAction[] = [
    { op: "setViewport", width: 320, height: 568 },
    { op: "mockLocation", mode: "fixed" },
    // A pending question adds the chip above the nav bar on every later step.
    { op: "createPendingRadar" },
    // 320x568: every placement type keeps reticle and actions clear.
    { op: "beginPlacement", kind: "matching", category: HOSPITALS },
    { op: "dragMap", dx: 45, dy: 18 },
    { op: "confirm", kind: "matching" },
    { op: "beginPlacement", kind: "matching", category: HOSPITALS },
    { op: "cancel", kind: "matching" },
    { op: "beginPlacement", kind: "radar" },
    { op: "dragMap", dx: -35, dy: 22 },
    { op: "confirm", kind: "radar" },
    { op: "beginPlacement", kind: "thermometer", endpoint: "start" },
    { op: "dragMap", dx: -30, dy: 16 },
    { op: "confirm", kind: "thermometer" },
    { op: "beginPlacement", kind: "thermometer", endpoint: "finish" },
    { op: "dragMap", dx: 38, dy: -14 },
    { op: "confirm", kind: "thermometer" },
    // 390x844: repeat the same placement matrix on the larger phone.
    { op: "setViewport", width: 390, height: 844 },
    { op: "beginPlacement", kind: "matching", category: HOSPITALS },
    { op: "dragMap", dx: 52, dy: -20 },
    { op: "confirm", kind: "matching" },
    { op: "beginPlacement", kind: "radar" },
    { op: "dragMap", dx: -48, dy: 26 },
    { op: "confirm", kind: "radar" },
    { op: "beginPlacement", kind: "thermometer", endpoint: "start" },
    { op: "dragMap", dx: -42, dy: 20 },
    { op: "confirm", kind: "thermometer" },
    { op: "beginPlacement", kind: "thermometer", endpoint: "finish" },
    { op: "dragMap", dx: 46, dy: -18 },
    { op: "confirm", kind: "thermometer" },
];

type ExpectedPoint = { longitude: number; latitude: number } | null;

type WorldState = {
    expected: ExpectedPoint;
    expectedEndpoint: "start" | "finish" | null;
};

function intersects(
    a: { left: number; top: number; right: number; bottom: number },
    b: { left: number; top: number; right: number; bottom: number }
): boolean {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function draftPoint(
    snapshot: PlacementSnapshot,
    kind: PlacementKind,
    endpoint: "start" | "finish" | null
): { longitude: number; latitude: number } | null {
    const draft = snapshot.draft;
    if (!draft || draft.kind !== kind) return null;
    if (draft.kind === "radar") return draft.center;
    if (draft.kind === "matching") return draft.anchor;
    return endpoint === "finish" ? draft.finish : draft.start;
}

function placementGeometryIsClear(snapshot: PlacementSnapshot): boolean {
    const { crosshair, panelRect, navRect, pendingRect, buttons, viewport } = snapshot;
    if (!crosshair || !panelRect) return false;
    const screen = { left: 0, top: 0, right: viewport.width, bottom: viewport.height };
    const reticleOnScreen =
        crosshair.left >= screen.left &&
        crosshair.right <= screen.right &&
        crosshair.top >= screen.top &&
        crosshair.bottom <= screen.bottom;
    const reticleCompact = crosshair.width > 0 && crosshair.width <= 44 &&
        crosshair.height > 0 && crosshair.height <= 44;
    const reticleClearOfSheet = crosshair.bottom <= panelRect.top;
    // Asking surfaces hide the phone map dock, so the nav only needs clearing
    // while it is actually rendered.
    const sheetClearOfNav = !navRect || panelRect.bottom <= navRect.top + 0.25;
    const sheetClearOfPending = !pendingRect || !intersects(panelRect, pendingRect);
    const noUiOverlap = snapshot.crosshairOverlaps.length === 0;
    const confirm = buttons.find((button) => button.testId.endsWith("-confirm-crosshair"));
    const cancel = buttons.find((button) => button.testId.endsWith("-cancel-pick"));
    const buttonVisible = (button: (typeof buttons)[number] | undefined) =>
        Boolean(
            button &&
                button.width > 0 &&
                button.height > 0 &&
                button.left >= screen.left &&
                button.right <= screen.right &&
                button.top >= screen.top &&
                button.bottom <= screen.bottom &&
                button.hit &&
                (!navRect || !intersects(button, navRect)) &&
                (!pendingRect || !intersects(button, pendingRect))
        );
    return reticleOnScreen &&
        reticleCompact &&
        reticleClearOfSheet &&
        sheetClearOfNav &&
        sheetClearOfPending &&
        noUiOverlap &&
        buttonVisible(confirm) &&
        buttonVisible(cancel);
}

function closeEnough(
    actual: { longitude: number; latitude: number } | null,
    expected: ExpectedPoint
): boolean {
    if (!actual || !expected) return false;
    return Math.abs(actual.longitude - expected.longitude) < 0.0002 &&
        Math.abs(actual.latitude - expected.latitude) < 0.0002;
}

export default test<PlacementAction, WorldState, { placement: typeof placement }>({
    id: "seeker-placement-phone",
    maxSteps: ACTIONS.length,
    hosts: { placement },
    state: () => ({ expected: null, expectedEndpoint: null }),
    choices({ step }) {
        const action = ACTIONS[step - 1];
        return action ? [choice(action)] : [];
    },
    act(world, action) {
        if (action.op === "confirm") {
            world.state.expected = world.snapshots.placement.reticleGeo;
        }
        if (action.op === "beginPlacement" && action.kind === "thermometer") {
            world.state.expectedEndpoint = action.endpoint ?? "start";
        }
        if (action.op === "dragMap") {
            // The next confirm compares against the post-drag observation.
            world.state.expected = null;
        }
        world.hosts.placement.send(action);
    },
    check({ step, state, snapshots: { placement: snapshot } }: {
        step: number;
        state: WorldState;
        snapshots: { placement: PlacementSnapshot };
    }) {
        const action = ACTIONS[step - 1];
        if (!action) return;
        const kind = action.op === "beginPlacement" || action.op === "confirm" ||
                action.op === "cancel"
            ? action.kind
            : null;
        if (action.op === "setViewport") {
            expect(snapshot.viewport.width, "viewport-width-applied")
                .toEqual(action.width);
            expect(snapshot.viewport.height, "viewport-height-applied")
                .toEqual(action.height);
        }
        if (action.op === "beginPlacement") {
            expect(Boolean(snapshot.crosshair), `${action.kind}-reticle-visible-at-${snapshot.viewport.width}`)
                .toEqual(true);
            expect(
                placementGeometryIsClear(snapshot),
                `${action.kind}-placement-clear-at-${snapshot.viewport.width}`
            ).toEqual(true);
            expect(snapshot.crosshairOverlaps, `${action.kind}-reticle-unobstructed-${snapshot.viewport.width}`)
                .toEqual([]);
            expect(
                snapshot.buttons.some((button) => button.testId === `${action.kind}-confirm-crosshair`),
                `${action.kind}-confirm-visible-${snapshot.viewport.width}`
            ).toEqual(true);
            expect(
                snapshot.buttons.some((button) => button.testId === `${action.kind}-cancel-pick`),
                `${action.kind}-cancel-visible-${snapshot.viewport.width}`
            ).toEqual(true);
            if (snapshot.pendingRect) {
                expect(
                    Boolean(snapshot.panelRect && snapshot.panelRect.bottom <= snapshot.pendingRect.top + 0.25),
                    `pending-chip-clear-of-sheet-at-${snapshot.viewport.width}`
                ).toEqual(true);
            }
            if (action.kind === "radar") {
                expect(
                    !snapshot.radarPinRect ||
                        !snapshot.crosshair ||
                        !intersects(snapshot.radarPinRect, snapshot.crosshair),
                    `radar-pin-clear-of-reticle-${snapshot.viewport.width}`
                ).toEqual(true);
            }
            if (action.kind === "thermometer") {
                const pins = [snapshot.thermometerStartRect, snapshot.thermometerFinishRect]
                    .filter((rect): rect is NonNullable<typeof rect> => Boolean(rect));
                expect(
                    pins.every((pin) => !snapshot.crosshair || !intersects(pin, snapshot.crosshair)),
                    `thermometer-pins-clear-of-reticle-${snapshot.viewport.width}`
                ).toEqual(true);
            }
        }
        if (action.op === "dragMap") {
            expect(Boolean(snapshot.reticleGeo), "reticle-geo-after-pan").toEqual(true);
        }
        if (action.op === "confirm") {
            expect(snapshot.crosshair, `${action.kind}-crosshair-hidden-after-confirm`).toEqual(null);
            expect(
                closeEnough(
                    draftPoint(snapshot, action.kind, state.expectedEndpoint),
                    state.expected
                ),
                `${action.kind}-confirm-accurate-under-pan-${snapshot.viewport.width}`
            ).toEqual(true);
        }
        if (action.op === "cancel") {
            expect(snapshot.crosshair, `${action.kind}-crosshair-hidden-after-cancel`).toEqual(null);
            expect(snapshot.panel, `${action.kind}-panel-stays-open-after-cancel`)
                .toEqual(action.kind);
        }
    },
});
