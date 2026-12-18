import assert from "node:assert/strict";
import test from "node:test";

import {
    MAP_URL,
    configureGeolocation,
    emitGeolocation,
    findDeployedLinks,
    openDeployedUrl,
    readExchange,
    resolveGeolocation,
    setClipboardMode,
    setHandoffMode,
    type GeoPoint,
} from "./exchangeHarness.ts";
import { launchIsolatedDevices } from "./thermometerHost.ts";

const POINT_A: GeoPoint = { latitude: 37.7749, longitude: -122.4194 };
const POINT_B: GeoPoint = { latitude: 37.7849, longitude: -122.4094 };
const POINT_C: GeoPoint = { latitude: 37.7649, longitude: -122.4294 };

function assertUnderDeployedBase(url: string): void {
    const parsed = new URL(url);
    assert.equal(parsed.origin, MAP_URL.origin);
    assert.ok(parsed.pathname.startsWith(MAP_URL.pathname));
}

test("seeker and hider devices have isolated state and open deployed-base links", { timeout: 30_000 }, async () => {
    const devices = await launchIsolatedDevices({
        seeker: {
            handoff: "available",
            clipboard: "allow",
            geolocation: { mode: "fresh", point: POINT_A, accuracy: 12 },
        },
        hider: {
            handoff: "unavailable",
            clipboard: "fail",
            geolocation: { mode: "denied" },
        },
    });
    try {
        assertUnderDeployedBase(devices.seeker.page.url());
        assertUnderDeployedBase(devices.hider.page.url());
        assert.notEqual(devices.seeker.context, devices.hider.context);

        await devices.seeker.page.evaluate(() => {
            localStorage.setItem("seeker-only-state", "present");
        });
        assert.equal(
            await devices.hider.page.evaluate(() => localStorage.getItem("seeker-only-state")),
            null,
            "local storage is not shared between devices"
        );

        const seekerInitial = await readExchange(devices.seeker.page);
        const hiderInitial = await readExchange(devices.hider.page);
        assert.equal(seekerInitial.handoff.mode, "available");
        assert.equal(seekerInitial.handoff.supported, true);
        assert.equal(seekerInitial.clipboard.mode, "allow");
        assert.equal(seekerInitial.geolocation.mode, "fresh");
        assert.deepEqual(seekerInitial.geolocation.point, POINT_A);
        assert.equal(seekerInitial.geolocation.accuracy, 12);
        assert.equal(hiderInitial.handoff.mode, "unavailable");
        assert.equal(hiderInitial.handoff.supported, false);
        assert.equal(hiderInitial.clipboard.mode, "fail");
        assert.equal(hiderInitial.geolocation.mode, "denied");

        const questionLink = new URL("#question=radar-probe", MAP_URL).href;
        const relativeLink = "/jetlag-helper/#question=relative-probe";
        assert.deepEqual(findDeployedLinks(`Question: ${questionLink} — answer soon`), [questionLink]);
        assert.deepEqual(
            findDeployedLinks(`Open in Jet Lag Helper: ${relativeLink}`),
            [relativeLink]
        );
        await devices.hider.openUrl(relativeLink);
        const openedRelative = new URL(relativeLink, MAP_URL.href).href;
        assert.equal(devices.hider.page.url(), openedRelative);
        await devices.hider.page.locator(".mapboxgl-canvas").waitFor();
        assertUnderDeployedBase(devices.hider.page.url());
        assert.equal((await readExchange(devices.hider.page)).url, openedRelative);
        assert.notEqual((await readExchange(devices.seeker.page)).url, openedRelative);
        await devices.hider.openUrl(questionLink);
        assert.equal(devices.hider.page.url(), questionLink);
        await devices.hider.page.locator(".mapboxgl-canvas").waitFor();
        assert.equal(
            await devices.hider.page.evaluate(() => localStorage.getItem("seeker-only-state")),
            null,
            "opening a link does not import the Seeker's local state"
        );

        await assert.rejects(
            () => openDeployedUrl(devices.hider.page, "http://jetlag.localhost/elsewhere/#q"),
            /deployed base/
        );
        await assert.rejects(
            () => openDeployedUrl(devices.hider.page, "https://example.test/jetlag-helper/#q"),
            /deployed base/
        );
    } finally {
        await devices.close();
    }
});

test("handoff and clipboard controls capture messages and simulate success and fallbacks", { timeout: 30_000 }, async () => {
    const devices = await launchIsolatedDevices();
    try {
        const { seeker, hider } = devices;
        const question = {
            title: "Jet Lag question",
            text: "Is my pin inside 1 mile of the center?",
            url: new URL("#question=abc", MAP_URL).href,
        };

        await seeker.page.evaluate((data) => navigator.share(data), question);
        let seekerCapture = await readExchange(seeker.page);
        assert.deepEqual(seekerCapture.handoff.last?.data, question);
        assert.equal(seekerCapture.handoff.last?.outcome, "returned");
        assert.equal(seekerCapture.handoff.calls.length, 1);
        assert.equal(
            await seeker.page.evaluate((data) => navigator.canShare(data), {
                text: "probe",
            }),
            true
        );
        seekerCapture = await readExchange(seeker.page);
        assert.equal(seekerCapture.handoff.canShareCalls.length, 1);

        await setHandoffMode(seeker.page, "cancel");
        const cancelName = await seeker.page.evaluate(async () => {
            try {
                await navigator.share({ text: "cancel me" });
                return "resolved";
            } catch (error) {
                return (error as DOMException).name;
            }
        });
        assert.equal(cancelName, "AbortError");
        seekerCapture = await readExchange(seeker.page);
        assert.equal(seekerCapture.handoff.last?.outcome, "cancelled");

        await setHandoffMode(seeker.page, "fail");
        const failName = await seeker.page.evaluate(async () => {
            try {
                await navigator.share({ text: "fail me" });
                return "resolved";
            } catch (error) {
                return (error as Error).name;
            }
        });
        assert.equal(failName, "Error");
        seekerCapture = await readExchange(seeker.page);
        assert.equal(seekerCapture.handoff.last?.outcome, "failed");

        await setHandoffMode(seeker.page, "unavailable");
        seekerCapture = await readExchange(seeker.page);
        assert.equal(seekerCapture.handoff.supported, false);
        assert.equal(
            await seeker.page.evaluate(() => typeof navigator.share),
            "undefined"
        );
        await setHandoffMode(seeker.page, "available");
        assert.equal((await readExchange(seeker.page)).handoff.supported, true);

        await seeker.page.evaluate(() =>
            navigator.clipboard.writeText("Question: first copy")
        );
        seekerCapture = await readExchange(seeker.page);
        assert.equal(seekerCapture.clipboard.text, "Question: first copy");
        assert.equal(seekerCapture.clipboard.lastText, "Question: first copy");
        assert.equal(seekerCapture.clipboard.last?.outcome, "succeeded");
        assert.equal(seekerCapture.clipboard.last?.source, "clipboard.writeText");

        await setClipboardMode(seeker.page, "fail");
        const clipboardError = await seeker.page.evaluate(async () => {
            try {
                await navigator.clipboard.writeText("Question: failed copy");
                return null;
            } catch (error) {
                return (error as DOMException).name;
            }
        });
        assert.equal(clipboardError, "NotAllowedError");
        seekerCapture = await readExchange(seeker.page);
        assert.equal(seekerCapture.clipboard.last?.outcome, "failed");
        assert.equal(seekerCapture.clipboard.lastText, "Question: failed copy");
        assert.equal(
            seekerCapture.clipboard.text,
            "Question: first copy",
            "a failed write leaves the previous clipboard text untouched"
        );

        // Hider controls are independent of the Seeker's controls.
        await setClipboardMode(hider.page, "allow");
        await setHandoffMode(hider.page, "cancel");
        await hider.page.evaluate(() => navigator.clipboard.writeText("Answer link"));
        const hiderCapture = await readExchange(hider.page);
        assert.equal(hiderCapture.clipboard.text, "Answer link");
        const hiderShare = await hider.page.evaluate(async () => {
            try {
                await navigator.share({ text: "answer" });
                return "resolved";
            } catch (error) {
                return (error as DOMException).name;
            }
        });
        assert.equal(hiderShare, "AbortError");
        const seekerAfterHider = await readExchange(seeker.page);
        assert.equal(seekerAfterHider.clipboard.mode, "fail");
        assert.equal(seekerAfterHider.clipboard.lastText, "Question: failed copy");
        assert.equal(seekerAfterHider.handoff.mode, "available");

        // Harness configuration and captures survive a reload in the same context.
        await setHandoffMode(seeker.page, "cancel");
        await seeker.page.reload();
        await seeker.page.locator(".mapboxgl-canvas").waitFor();
        const reloaded = await readExchange(seeker.page);
        assert.equal(reloaded.handoff.mode, "cancel");
        assert.equal(reloaded.clipboard.mode, "fail");
        assert.equal(reloaded.clipboard.lastText, "Question: failed copy");
        assert.equal(reloaded.handoff.calls.length, 3);
    } finally {
        await devices.close();
    }
});

test("denied, delayed and fresh geolocation are separately controllable per device", { timeout: 30_000 }, async () => {
    const devices = await launchIsolatedDevices();
    try {
        const { seeker, hider } = devices;

        await configureGeolocation(seeker.page, {
            mode: "fresh",
            point: POINT_A,
            accuracy: 14,
        });
        const seekerInitial = await seeker.page.evaluate(
            () =>
                new Promise<{ latitude: number; longitude: number; accuracy: number }>(
                    (resolve, reject) => {
                        navigator.geolocation.getCurrentPosition(
                            (position) =>
                                resolve({
                                    latitude: position.coords.latitude,
                                    longitude: position.coords.longitude,
                                    accuracy: position.coords.accuracy,
                                }),
                            (error) => reject(new Error(error.message))
                        );
                    }
                )
        );
        assert.deepEqual(seekerInitial, { ...POINT_A, accuracy: 14 });
        await seeker.page.evaluate(() => {
            const scope = window as unknown as {
                __seekerFixes?: GeoPoint[];
                __seekerWatch?: number;
            };
            scope.__seekerFixes = [];
            scope.__seekerWatch = navigator.geolocation.watchPosition((position) => {
                scope.__seekerFixes?.push({
                    latitude: position.coords.latitude,
                    longitude: position.coords.longitude,
                });
            });
        });

        await configureGeolocation(hider.page, { mode: "denied", point: POINT_B });
        const denied = await hider.page.evaluate(
            () =>
                new Promise<{ code: number; message: string }>((resolve) => {
                    navigator.geolocation.getCurrentPosition(
                        () => resolve({ code: 0, message: "unexpected success" }),
                        (error) => resolve({ code: error.code, message: error.message })
                    );
                })
        );
        assert.equal(denied.code, 1);
        const deniedWatch = await hider.page.evaluate(
            () =>
                new Promise<number>((resolve) => {
                    navigator.geolocation.watchPosition(
                        () => resolve(0),
                        (error) => resolve(error.code)
                    );
                })
        );
        assert.equal(deniedWatch, 1);

        await emitGeolocation(seeker.page, POINT_B);
        const seekerFixes = await seeker.page.evaluate(
            () =>
                (window as unknown as { __seekerFixes?: GeoPoint[] }).__seekerFixes ?? []
        );
        assert.deepEqual(seekerFixes, [POINT_A, POINT_B]);
        const seekerGeo = await readExchange(seeker.page);
        assert.equal(seekerGeo.geolocation.mode, "fresh");
        assert.equal(seekerGeo.geolocation.watches, 1);
        const hiderGeoDenied = await readExchange(hider.page);
        assert.equal(hiderGeoDenied.geolocation.mode, "denied");
        assert.equal(hiderGeoDenied.geolocation.watches, 0);

        await configureGeolocation(hider.page, { mode: "delayed", point: POINT_A });
        await hider.page.evaluate(() => {
            const scope = window as unknown as {
                __delayedCurrent?: GeoPoint | null;
                __delayedFixes?: GeoPoint[];
            };
            scope.__delayedCurrent = null;
            scope.__delayedFixes = [];
            navigator.geolocation.getCurrentPosition((position) => {
                scope.__delayedCurrent = {
                    latitude: position.coords.latitude,
                    longitude: position.coords.longitude,
                };
            });
            navigator.geolocation.watchPosition((position) => {
                scope.__delayedFixes?.push({
                    latitude: position.coords.latitude,
                    longitude: position.coords.longitude,
                });
            });
        });
        let delayed = await readExchange(hider.page);
        assert.equal(delayed.geolocation.mode, "delayed");
        assert.equal(delayed.geolocation.delayedResolved, false);
        assert.equal(delayed.geolocation.pendingRequests, 1);
        assert.equal(delayed.geolocation.watches, 1);
        assert.equal(
            await hider.page.evaluate(
                () =>
                    (window as unknown as { __delayedCurrent?: GeoPoint | null })
                        .__delayedCurrent
            ),
            null
        );

        await resolveGeolocation(hider.page, POINT_C);
        delayed = await readExchange(hider.page);
        assert.equal(delayed.geolocation.delayedResolved, true);
        assert.equal(delayed.geolocation.pendingRequests, 0);
        assert.deepEqual(delayed.geolocation.point, POINT_C);
        const delayedResults = await hider.page.evaluate(() => {
            const scope = window as unknown as {
                __delayedCurrent?: GeoPoint | null;
                __delayedFixes?: GeoPoint[];
            };
            return {
                current: scope.__delayedCurrent,
                fixes: scope.__delayedFixes ?? [],
            };
        });
        assert.deepEqual(delayedResults.current, POINT_C);
        assert.deepEqual(delayedResults.fixes, [POINT_C]);

        await emitGeolocation(hider.page, POINT_B);
        const delayedAfterFix = await hider.page.evaluate(
            () =>
                (window as unknown as { __delayedFixes?: GeoPoint[] }).__delayedFixes ?? []
        );
        assert.deepEqual(delayedAfterFix, [POINT_C, POINT_B]);

        await configureGeolocation(hider.page, { mode: "fresh", point: POINT_A });
        const fresh = await hider.page.evaluate(
            () =>
                new Promise<GeoPoint>((resolve) => {
                    navigator.geolocation.getCurrentPosition((position) =>
                        resolve({
                            latitude: position.coords.latitude,
                            longitude: position.coords.longitude,
                        })
                    );
                })
        );
        assert.deepEqual(fresh, POINT_A);
        const finalSeekerFixes = await seeker.page.evaluate(
            () =>
                (window as unknown as { __seekerFixes?: GeoPoint[] }).__seekerFixes ?? []
        );
        assert.deepEqual(finalSeekerFixes, [POINT_A, POINT_B]);
    } finally {
        await devices.close();
    }
});
