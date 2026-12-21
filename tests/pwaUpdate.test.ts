import assert from "node:assert/strict";
import test from "node:test";

import {
    monitorPwaUpdates,
    PWA_UPDATE_PERIODIC_CHECK_MS,
    PWA_UPDATE_THROTTLE_MS,
    type PwaUpdateMonitorEnvironment,
    type PwaUpdateRegistration,
} from "../src/utils/pwaUpdate.ts";

type Listener = () => void;
type EventName = "visibility" | "focus" | "pageshow" | "online";

function deferred() {
    let resolve!: () => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<void>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

function createHarness(options: {
    visible?: boolean;
    now?: number;
    throttleMs?: number;
    periodicMs?: number;
} = {}) {
    const listeners: Record<EventName, Set<Listener>> = {
        visibility: new Set(),
        focus: new Set(),
        pageshow: new Set(),
        online: new Set(),
    };
    const intervals = new Map<number, { callback: Listener; delayMs: number }>();
    let nextInterval = 1;
    let visible = options.visible ?? true;
    let now = options.now ?? 1_000;
    const errors: unknown[] = [];

    const environment: PwaUpdateMonitorEnvironment = {
        isVisible: () => visible,
        now: () => now,
        addVisibilityListener(listener) {
            listeners.visibility.add(listener);
            return () => listeners.visibility.delete(listener);
        },
        addFocusListener(listener) {
            listeners.focus.add(listener);
            return () => listeners.focus.delete(listener);
        },
        addPageShowListener(listener) {
            listeners.pageshow.add(listener);
            return () => listeners.pageshow.delete(listener);
        },
        addOnlineListener(listener) {
            listeners.online.add(listener);
            return () => listeners.online.delete(listener);
        },
        setInterval(callback, delayMs) {
            const id = nextInterval++;
            intervals.set(id, { callback, delayMs });
            return id;
        },
        clearInterval(id) {
            intervals.delete(id as number);
        },
        onError(error) {
            errors.push(error);
        },
        throttleMs: options.throttleMs,
        periodicMs: options.periodicMs,
    };

    function fire(name: EventName) {
        for (const listener of listeners[name]) listener();
    }

    function listenerCount() {
        return Object.values(listeners).reduce(
            (total, set) => total + set.size,
            0
        );
    }

    return {
        environment,
        errors,
        intervals,
        listenerCount,
        fire,
        setVisible(next: boolean) {
            visible = next;
        },
        advance(ms: number) {
            now += ms;
        },
    };
}

function createRegistration(update: () => Promise<unknown>) {
    let calls = 0;
    const registration: PwaUpdateRegistration = {
        update() {
            calls += 1;
            return update();
        },
    };
    return {
        registration,
        get calls() {
            return calls;
        },
    };
}

async function settle() {
    await new Promise<void>((resolve) => setImmediate(resolve));
    await new Promise<void>((resolve) => setImmediate(resolve));
}

test("returning to the app checks for updates only while visible", async () => {
    const harness = createHarness({ now: 1_000 });
    const spy = createRegistration(async () => undefined);
    const monitor = monitorPwaUpdates(spy.registration, harness.environment);

    harness.setVisible(false);
    harness.fire("visibility");
    harness.fire("focus");
    await settle();
    assert.equal(spy.calls, 0);

    harness.setVisible(true);
    harness.fire("visibility");
    await settle();
    assert.equal(spy.calls, 1);

    harness.fire("visibility");
    await settle();
    assert.equal(spy.calls, 1, "repeated return is throttled");

    harness.advance(PWA_UPDATE_THROTTLE_MS);
    harness.fire("focus");
    await settle();
    assert.equal(spy.calls, 2);

    harness.advance(PWA_UPDATE_THROTTLE_MS);
    harness.fire("pageshow");
    await settle();
    assert.equal(spy.calls, 3);

    harness.advance(PWA_UPDATE_THROTTLE_MS);
    harness.fire("online");
    await settle();
    assert.equal(spy.calls, 4);

    monitor.dispose();
});

test("concurrent checks share one update request and force bypasses the throttle", async () => {
    const harness = createHarness();
    const pending = deferred();
    const spy = createRegistration(() => pending.promise);
    const monitor = monitorPwaUpdates(spy.registration, harness.environment);

    const first = monitor.check();
    const second = monitor.check({ force: true });
    await Promise.resolve();
    assert.equal(spy.calls, 1);

    pending.resolve();
    await Promise.all([first, second]);
    await settle();

    harness.fire("focus");
    await settle();
    assert.equal(spy.calls, 1, "throttle still applies after completion");

    await monitor.check({ force: true });
    assert.equal(spy.calls, 2);
    monitor.dispose();
});

test("a failed check is reported without rejecting or blocking later checks", async () => {
    const harness = createHarness();
    const failure = new Error("offline");
    const spy = createRegistration(async () => {
        if (spy.calls === 1) throw failure;
        return undefined;
    });
    const monitor = monitorPwaUpdates(spy.registration, harness.environment);

    await monitor.check();
    assert.deepEqual(harness.errors, [failure]);

    harness.advance(PWA_UPDATE_THROTTLE_MS);
    await monitor.check();
    assert.equal(spy.calls, 2);
    assert.deepEqual(harness.errors, [failure]);
    monitor.dispose();
});

test("periodic checks run on the configured interval and dispose cleans up", async () => {
    const harness = createHarness({ periodicMs: PWA_UPDATE_PERIODIC_CHECK_MS });
    const spy = createRegistration(async () => undefined);
    const monitor = monitorPwaUpdates(spy.registration, harness.environment);

    assert.equal(harness.intervals.size, 1);
    const [timer] = Array.from(harness.intervals.values());
    assert.equal(timer.delayMs, PWA_UPDATE_PERIODIC_CHECK_MS);

    timer.callback();
    await settle();
    assert.equal(spy.calls, 1);

    monitor.dispose();
    assert.equal(harness.intervals.size, 0);
    assert.equal(harness.listenerCount(), 0);

    harness.fire("focus");
    await monitor.check({ force: true });
    await settle();
    assert.equal(spy.calls, 1, "disposed monitors never check again");
});

test("periodic checking can be turned off", () => {
    const harness = createHarness({ periodicMs: 0 });
    const spy = createRegistration(async () => undefined);
    const monitor = monitorPwaUpdates(spy.registration, harness.environment);
    assert.equal(harness.intervals.size, 0);
    monitor.dispose();
});
