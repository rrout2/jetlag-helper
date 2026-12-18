import assert from "node:assert/strict";
import test from "node:test";

import type { CluePoint } from "../src/utils/clues.ts";
import {
    IDLE_HIDER_PLACEMENT,
    beginHiderPlacement,
    cancelHiderPlacement,
    confirmHiderPlacement,
    failHiderLocationFix,
    locationFailureStatus,
    placeHiderCandidateManually,
    receiveHiderLocationFix,
    requestHiderLocationFix,
} from "../src/utils/hiderPlacement.ts";

const SAVED = { longitude: -122.4194, latitude: 37.7749 };
const FIX = { longitude: -122.418, latitude: 37.7755 };
const MANUAL = { longitude: -122.43, latitude: 37.76 };

function flushAsync() {
    return new Promise((resolve) => setImmediate(resolve));
}

test("starting without a saved point requests one device fix and waits for confirmation", () => {
    const started = beginHiderPlacement(IDLE_HIDER_PLACEMENT, null);
    assert.equal(started.state.active, true);
    assert.equal(started.state.candidate, null);
    assert.equal(started.state.locationStatus, "locating");
    assert.equal(typeof started.locationRequest, "number");

    const fixed = receiveHiderLocationFix(
        started.state,
        started.locationRequest as number,
        FIX
    );
    assert.deepEqual(fixed.candidate, FIX);
    assert.equal(fixed.candidateSource, "device");
    assert.equal(fixed.locationStatus, "available");

    const confirmed = confirmHiderPlacement(fixed);
    assert.deepEqual(confirmed.confirmed, FIX);
    assert.equal(confirmed.state.active, false);
    assert.equal(confirmed.state.candidate, null);
    assert.equal(confirmed.state.candidateSource, null);
    assert.equal(confirmed.state.locationStatus, "idle");
    assert.deepEqual(confirmHiderPlacement(confirmed.state).confirmed, null);
});

test("a manual choice wins over a late fix and works while location is denied", () => {
    const started = beginHiderPlacement(IDLE_HIDER_PLACEMENT, null);
    const requestId = started.locationRequest as number;

    const denied = failHiderLocationFix(started.state, requestId, "denied");
    assert.equal(denied.locationStatus, "denied");
    assert.equal(denied.candidate, null);

    const manual = placeHiderCandidateManually(denied, MANUAL);
    assert.deepEqual(manual.candidate, MANUAL);
    assert.equal(manual.candidateSource, "manual");
    assert.equal(manual.locationStatus, "available");

    const afterFix = receiveHiderLocationFix(manual, requestId, FIX);
    assert.deepEqual(afterFix.candidate, MANUAL);
    assert.equal(afterFix.candidateSource, "manual");

    const afterLateFailure = failHiderLocationFix(afterFix, requestId, "unavailable");
    assert.equal(afterLateFailure, afterFix);
    assert.deepEqual(confirmHiderPlacement(afterFix).confirmed, MANUAL);
});

test("a manual adjustment before any fix cancels the pending device request", () => {
    const started = beginHiderPlacement(IDLE_HIDER_PLACEMENT, null);
    const requestId = started.locationRequest as number;

    const manual = placeHiderCandidateManually(started.state, MANUAL);
    assert.notEqual(manual.requestId, started.state.requestId);

    const lateFix = receiveHiderLocationFix(manual, requestId, FIX);
    assert.equal(lateFix, manual);
    assert.deepEqual(confirmHiderPlacement(lateFix).confirmed, MANUAL);
});

test("cancelling placement discards the tentative pin and ignores late fixes", () => {
    const started = beginHiderPlacement(IDLE_HIDER_PLACEMENT, null);
    const requestId = started.locationRequest as number;
    const fixed = receiveHiderLocationFix(started.state, requestId, FIX);

    const cancelled = cancelHiderPlacement(fixed);
    assert.equal(cancelled.active, false);
    assert.equal(cancelled.candidate, null);
    assert.equal(receiveHiderLocationFix(cancelled, requestId, FIX), cancelled);
    assert.equal(confirmHiderPlacement(cancelled).confirmed, null);
});

test("correcting a saved point starts from that point and needs explicit confirmation", () => {
    const correction = beginHiderPlacement(IDLE_HIDER_PLACEMENT, SAVED);
    assert.equal(correction.locationRequest, null);
    assert.equal(correction.state.active, true);
    assert.deepEqual(correction.state.candidate, SAVED);
    assert.equal(correction.state.candidateSource, "manual");
    assert.equal(correction.state.locationStatus, "available");
    assert.equal(
        receiveHiderLocationFix(correction.state, 999, FIX),
        correction.state
    );

    const moved = placeHiderCandidateManually(correction.state, MANUAL);
    assert.deepEqual(confirmHiderPlacement(moved).confirmed, MANUAL);

    const cancelled = cancelHiderPlacement(moved);
    assert.equal(cancelled.active, false);
    assert.equal(cancelled.candidate, null);
    assert.equal(confirmHiderPlacement(cancelled).confirmed, null);
});

test("beginning placement twice keeps the first request active", () => {
    const first = beginHiderPlacement(IDLE_HIDER_PLACEMENT, null);
    const second = beginHiderPlacement(first.state, null);

    assert.equal(second.locationRequest, null);
    assert.equal(second.state, first.state);
});

test("a stale or failed request cannot replace a usable candidate", () => {
    const started = beginHiderPlacement(IDLE_HIDER_PLACEMENT, null);
    const requestId = started.locationRequest as number;

    assert.equal(
        failHiderLocationFix(started.state, requestId + 1, "denied"),
        started.state
    );
    const unavailable = failHiderLocationFix(started.state, requestId, "unavailable");
    assert.equal(unavailable.locationStatus, "unavailable");
    assert.equal(unavailable.candidate, null);

    const manual = placeHiderCandidateManually(unavailable, MANUAL);
    assert.equal(failHiderLocationFix(manual, requestId, "denied"), manual);
});

test("invalid points are never placed or confirmed", () => {
    const started = beginHiderPlacement(IDLE_HIDER_PLACEMENT, null);
    const requestId = started.locationRequest as number;
    const invalidFix = { longitude: 181, latitude: 37.7 };

    assert.equal(
        receiveHiderLocationFix(started.state, requestId, invalidFix),
        started.state
    );
    assert.equal(
        placeHiderCandidateManually(started.state, invalidFix),
        started.state
    );
});

test("location failures distinguish denied from unavailable", () => {
    assert.equal(locationFailureStatus({ code: 1 }), "denied");
    assert.equal(locationFailureStatus({ code: 2 }), "unavailable");
    assert.equal(locationFailureStatus(new Error("offline")), "unavailable");
    assert.equal(locationFailureStatus(null), "unavailable");
});

test("the geolocation seam reports a fix, classifies failures and can be cancelled", async () => {
    const received: CluePoint[] = [];
    const cancelSuccessful = requestHiderLocationFix(
        () => Promise.resolve(FIX),
        {
            onPoint: (point) => received.push(point),
            onFailure: () => assert.fail("unexpected failure"),
        }
    );
    await flushAsync();
    assert.deepEqual(received, [FIX]);
    cancelSuccessful();

    const failures: string[] = [];
    requestHiderLocationFix(
        () => Promise.reject({ code: 1 }),
        {
            onPoint: () => assert.fail("unexpected point"),
            onFailure: (status) => failures.push(status),
        }
    );
    await flushAsync();
    assert.deepEqual(failures, ["denied"]);

    let lateFailure: string[] = [];
    const cancelPending = requestHiderLocationFix(
        () => Promise.reject({ code: 1 }),
        {
            onPoint: () => assert.fail("unexpected point"),
            onFailure: (status) => { lateFailure = [status]; },
        }
    );
    cancelPending();
    await flushAsync();
    assert.deepEqual(lateFailure, []);
});
