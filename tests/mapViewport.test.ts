import assert from "node:assert/strict";
import test from "node:test";

import {
    placementReticleCenter,
    revealOffset,
    type ScreenRect,
} from "../src/utils/mapViewport.ts";

function rect(left: number, top: number, width: number, height: number): ScreenRect {
    return {
        left,
        top,
        right: left + width,
        bottom: top + height,
    };
}

const PHONE_VIEWPORT = rect(0, 0, 390, 844);

test("a fully visible pin is left alone", () => {
    const marker = rect(160, 300, 20, 20);
    const panel = rect(10, 10, 340, 200);

    assert.deepEqual(
        revealOffset({ marker, panel, viewport: PHONE_VIEWPORT }),
        { x: 0, y: 0 }
    );
});

test("a pin hidden by the panel moves just below it", () => {
    const marker = rect(190, 390, 20, 20);
    const panel = rect(10, 10, 340, 490);

    assert.deepEqual(
        revealOffset({ marker, panel, viewport: PHONE_VIEWPORT }),
        { x: 0, y: 118 }
    );
});

test("a pin beside the panel is not moved", () => {
    const marker = rect(360, 100, 20, 20);
    const panel = rect(10, 10, 340, 490);

    assert.deepEqual(
        revealOffset({ marker, panel, viewport: PHONE_VIEWPORT }),
        { x: 0, y: 0 }
    );
});

test("a pin already below the panel is not moved", () => {
    const marker = rect(190, 510, 20, 20);
    const panel = rect(10, 10, 340, 490);

    assert.deepEqual(
        revealOffset({ marker, panel, viewport: PHONE_VIEWPORT }),
        { x: 0, y: 0 }
    );
});

test("when there is no room below, the pin moves to the nearest clear side", () => {
    const viewport = rect(0, 0, 390, 400);
    const marker = rect(150, 300, 20, 20);
    const panel = rect(10, 10, 300, 380);

    assert.deepEqual(
        revealOffset({ marker, panel, viewport }),
        { x: 168, y: 0 }
    );
});

test("a pin outside the viewport is moved back inside the margin", () => {
    const marker = rect(380, 830, 20, 20);

    assert.deepEqual(
        revealOffset({ marker, viewport: PHONE_VIEWPORT }),
        { x: -18, y: -14 }
    );
});

test("the pin is kept inside both the panel gap and the viewport margin", () => {
    const viewport = rect(0, 0, 390, 620);
    const marker = rect(340, 450, 20, 20);
    const panel = rect(10, 10, 340, 460);

    // Down clears the panel but leaves the pin past the bottom edge, so the
    // helper must find a different clearance.
    const offset = revealOffset({ marker, panel, viewport });
    const moved = {
        left: marker.left + offset.x,
        right: marker.right + offset.x,
        top: marker.top + offset.y,
        bottom: marker.bottom + offset.y,
    };

    assert.ok(moved.left >= 8);
    assert.ok(moved.right <= 382);
    assert.ok(moved.top >= 8);
    assert.ok(moved.bottom <= 612);
    assert.ok(moved.top >= 468 || moved.left >= 358 || moved.right <= 2);
});

test("a panel that fills the viewport does not move the map for no benefit", () => {
    const viewport = rect(0, 0, 320, 568);
    const marker = rect(150, 300, 20, 20);
    const panel = rect(0, 0, 320, 568);

    assert.deepEqual(
        revealOffset({ marker, panel, viewport }),
        { x: 0, y: 0 }
    );
});

test("the phone reticle sits between the top edge and a compact sheet", () => {
    const viewport = rect(0, 0, 320, 568);
    const sheet = rect(8, 400, 304, 150);

    const center = placementReticleCenter({ viewport, panel: sheet });

    assert.equal(center.x, 160);
    assert.ok(center.y > 0 && center.y < sheet.top);
    assert.ok(center.y - 17 >= 0);
    assert.ok(center.y + 17 <= sheet.top);
});

test("the phone reticle recenters when the sheet and viewport change", () => {
    const compact = placementReticleCenter({
        viewport: rect(0, 0, 390, 844),
        panel: rect(8, 562, 374, 144),
    });
    const tallerSheet = placementReticleCenter({
        viewport: rect(0, 0, 390, 844),
        panel: rect(8, 420, 374, 286),
    });

    assert.equal(compact.x, 195);
    assert.ok(compact.y > tallerSheet.y);
    assert.ok(tallerSheet.y < 420 - 17);
});
