import type { Page } from "playwright-core";

/**
 * Deployed base URL served by the rendered journey harnesses. The app and its
 * assets are served from this subpath so links built from the deployed base
 * can be opened exactly as generated.
 */
export const MAP_URL = new URL("http://jetlag.localhost/jetlag-helper/");
export const DEPLOYED_BASE_PATH = MAP_URL.pathname;

export type GeoPoint = { latitude: number; longitude: number };

/** `fresh` is an immediate fix; later `moveLocation` calls emit fresh fixes. */
export type GeolocationMode =
    | "native"
    | "fixed"
    | "moving"
    | "fresh"
    | "denied"
    | "delayed";

export type HandoffMode = "available" | "cancel" | "fail" | "unavailable";
export type ClipboardMode = "allow" | "fail" | "unavailable";

export type LocationConfig = {
    mode?: GeolocationMode;
    point?: GeoPoint | null;
    accuracy?: number;
    /** Reset a delayed fix back to pending when configuring the same mode. */
    resetDelayed?: boolean;
};

export type HarnessDefaults = {
    handoff: HandoffMode;
    clipboard: ClipboardMode;
    geolocation: {
        mode: GeolocationMode;
        point: GeoPoint | null;
        accuracy: number;
    };
};

export type HarnessOptions = {
    handoff?: HandoffMode;
    clipboard?: ClipboardMode;
    geolocation?: LocationConfig;
};

export type ShareData = {
    title: string | null;
    text: string | null;
    url: string | null;
};

export type HandoffCall = {
    channel: "share";
    data: ShareData;
    outcome: "pending" | "returned" | "cancelled" | "failed";
};

export type CanShareCall = { data: ShareData; result: boolean };

export type ClipboardCall = {
    source: "clipboard.writeText" | "clipboard.write" | "execCommand.copy";
    text: string | null;
    outcome: "succeeded" | "failed";
};

export type HandoffSnapshot = {
    mode: HandoffMode;
    supported: boolean;
    calls: HandoffCall[];
    last: HandoffCall | null;
    canShareCalls: CanShareCall[];
};

export type ClipboardSnapshot = {
    mode: ClipboardMode;
    supported: boolean;
    /** Text currently held by the simulated clipboard (successful writes only). */
    text: string | null;
    /** Text of the most recent write attempt, including a failed one. */
    lastText: string | null;
    calls: ClipboardCall[];
    last: ClipboardCall | null;
};

export type GeolocationSnapshot = {
    mode: GeolocationMode;
    point: GeoPoint | null;
    accuracy: number;
    delayedResolved: boolean;
    pendingRequests: number;
    watches: number;
};

export type ExchangeSnapshot = {
    url: string;
    handoff: HandoffSnapshot;
    clipboard: ClipboardSnapshot;
    geolocation: GeolocationSnapshot;
};

type HarnessApi = {
    configureHandoff(mode: HandoffMode): void;
    configureClipboard(mode: ClipboardMode): void;
    configureGeolocation(config: LocationConfig): void;
    resolveGeolocation(point?: GeoPoint): void;
    emitGeolocation(point: GeoPoint): void;
    snapshot(): ExchangeSnapshot;
};

declare global {
    interface Window {
        __tearHarness?: HarnessApi;
    }
}

export function resolveHarnessDefaults(options: HarnessOptions = {}): HarnessDefaults {
    return {
        handoff: options.handoff ?? "available",
        clipboard: options.clipboard ?? "allow",
        geolocation: {
            mode: options.geolocation?.mode ?? "native",
            point: options.geolocation?.point ?? null,
            accuracy: options.geolocation?.accuracy ?? 8,
        },
    };
}

/**
 * Runs before app code in every document in a browser context. The state is
 * kept in sessionStorage under a harness-only key so configuration and
 * captured calls survive reloads without touching the app's local storage.
 */
export function harnessInitScript(defaults: HarnessDefaults): string {
    return String.raw`
(() => {
  "use strict";
  const KEY = "__tear_exchange_harness_v1";
  const DEFAULTS = __TEAR_HARNESS_DEFAULTS__;
  const freshDefaults = {
    handoffMode: DEFAULTS.handoff || "available",
    clipboardMode: DEFAULTS.clipboard || "allow",
    geolocation: {
      mode: (DEFAULTS.geolocation && DEFAULTS.geolocation.mode) || "native",
      point: (DEFAULTS.geolocation && DEFAULTS.geolocation.point) || null,
      accuracy: (DEFAULTS.geolocation && DEFAULTS.geolocation.accuracy) || 8,
      delayedResolved: false
    }
  };

  let restored = null;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) restored = JSON.parse(raw);
  } catch (error) {
    restored = null;
  }

  const sameShape = restored && typeof restored === "object" &&
    Array.isArray(restored.handoffCalls) &&
    Array.isArray(restored.canShareCalls) &&
    Array.isArray(restored.clipboardCalls) &&
    restored.geolocation && typeof restored.geolocation === "object";
  const state = sameShape ? restored : {
    handoffMode: freshDefaults.handoffMode,
    clipboardMode: freshDefaults.clipboardMode,
    handoffCalls: [],
    canShareCalls: [],
    clipboardCalls: [],
    clipboardText: null,
    geolocation: freshDefaults.geolocation
  };
  state.handoffCalls = state.handoffCalls || [];
  state.canShareCalls = state.canShareCalls || [];
  state.clipboardCalls = state.clipboardCalls || [];
  state.clipboardText = typeof state.clipboardText === "string" ? state.clipboardText : null;
  state.geolocation = Object.assign(
    { mode: "native", point: null, accuracy: 8, delayedResolved: false },
    state.geolocation || {}
  );
  if (typeof state.geolocation.accuracy !== "number") state.geolocation.accuracy = 8;

  function persist() {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(state));
    } catch (error) {
      // A page without accessible sessionStorage still keeps in-memory state.
    }
  }
  persist();

  function normalizeShareData(input) {
    if (typeof input === "string") {
      return { title: null, text: input, url: null };
    }
    const source = input && typeof input === "object" ? input : {};
    return {
      title: typeof source.title === "string" ? source.title : null,
      text: typeof source.text === "string" ? source.text : null,
      url: typeof source.url === "string" ? source.url : null
    };
  }

  function installHandoff() {
    const available = state.handoffMode !== "unavailable";
    try {
      Object.defineProperty(navigator, "share", {
        configurable: true,
        writable: true,
        value: available ? function share(data) {
          const call = {
            channel: "share",
            data: normalizeShareData(data),
            outcome: "pending"
          };
          state.handoffCalls.push(call);
          persist();
          if (state.handoffMode === "cancel") {
            call.outcome = "cancelled";
            persist();
            return Promise.reject(new DOMException("Share canceled", "AbortError"));
          }
          if (state.handoffMode === "fail") {
            call.outcome = "failed";
            persist();
            return Promise.reject(new Error("Share failed"));
          }
          return Promise.resolve().then(() => {
            if (call.outcome === "pending") {
              call.outcome = "returned";
              persist();
            }
          });
        } : undefined
      });
    } catch (error) {
      // If the property cannot be redefined, leave the browser value alone.
    }
    try {
      Object.defineProperty(navigator, "canShare", {
        configurable: true,
        writable: true,
        value: function canShare(data) {
          const result = state.handoffMode !== "unavailable";
          state.canShareCalls.push({
            data: normalizeShareData(data),
            result: result
          });
          persist();
          return result;
        }
      });
    } catch (error) {
      // Same as above.
    }
  }

  const originalExecCommand = typeof document.execCommand === "function"
    ? document.execCommand.bind(document)
    : null;

  function recordClipboard(source, text, outcome) {
    const value = typeof text === "string" ? text : null;
    state.clipboardCalls.push({ source, text: value, outcome });
    if (outcome === "succeeded" && value !== null) {
      state.clipboardText = value;
    }
    persist();
  }

  function clipboardFailure() {
    return Promise.reject(new DOMException("Clipboard write denied", "NotAllowedError"));
  }

  function installClipboard() {
    const clipboard = {
      writeText(text) {
        const value = String(text);
        if (state.clipboardMode !== "allow") {
          recordClipboard("clipboard.writeText", value, "failed");
          return clipboardFailure();
        }
        recordClipboard("clipboard.writeText", value, "succeeded");
        return Promise.resolve();
      },
      write(items) {
        if (state.clipboardMode !== "allow") {
          recordClipboard("clipboard.write", null, "failed");
          return clipboardFailure();
        }
        let text = Promise.resolve(null);
        try {
          const first = Array.isArray(items) ? items[0] : null;
          if (first && typeof first.getType === "function") {
            text = first.getType("text/plain").then((blob) => blob.text());
          }
        } catch (error) {
          text = Promise.resolve(null);
        }
        return text.then((value) => {
          recordClipboard("clipboard.write", value, "succeeded");
        });
      },
      readText() {
        return Promise.resolve(state.clipboardText || "");
      },
      read() {
        return Promise.resolve([]);
      }
    };
    try {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        get() {
          return state.clipboardMode === "unavailable" ? undefined : clipboard;
        }
      });
    } catch (error) {
      // Leave the browser clipboard in place when it cannot be overridden.
    }
    try {
      document.execCommand = function execCommand(command) {
        if (String(command).toLowerCase() !== "copy") {
          return originalExecCommand ? originalExecCommand.apply(document, arguments) : false;
        }
        let text = "";
        try {
          const active = document.activeElement;
          if (active && (active.tagName === "TEXTAREA" || active.tagName === "INPUT")) {
            const start = typeof active.selectionStart === "number" ? active.selectionStart : 0;
            const end = typeof active.selectionEnd === "number" ? active.selectionEnd : active.value.length;
            text = active.value.slice(start, end);
          }
          if (!text && window.getSelection) text = window.getSelection().toString();
        } catch (error) {
          text = "";
        }
        if (state.clipboardMode !== "allow") {
          recordClipboard("execCommand.copy", text, "failed");
          return false;
        }
        recordClipboard("execCommand.copy", text, "succeeded");
        return true;
      };
    } catch (error) {
      // Keep the native command when it cannot be replaced.
    }
  }

  const nativeGeo = navigator.geolocation || null;
  let nextWatchId = 1;
  const watches = new Map();
  const pendingRequests = [];
  let installedHandoff = false;

  function currentPoint() {
    const point = state.geolocation.point;
    return point && typeof point.latitude === "number" && typeof point.longitude === "number"
      ? { latitude: point.latitude, longitude: point.longitude }
      : null;
  }

  function makePosition() {
    const point = currentPoint();
    if (!point) return null;
    return {
      coords: {
        latitude: point.latitude,
        longitude: point.longitude,
        accuracy: state.geolocation.accuracy,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null
      },
      timestamp: Date.now()
    };
  }

  function denyLocation(error) {
    if (typeof error === "function") {
      error({ code: 1, message: "User denied Geolocation" });
    }
  }

  function unavailableLocation(error) {
    if (typeof error === "function") {
      error({ code: 2, message: "Position unavailable" });
    }
  }

  const geolocation = {
    getCurrentPosition(success, error, options) {
      const mode = state.geolocation.mode;
      if (mode === "native") {
        if (nativeGeo) return nativeGeo.getCurrentPosition(success, error, options);
        unavailableLocation(error);
        return;
      }
      if (mode === "denied") {
        denyLocation(error);
        return;
      }
      if (mode === "delayed" && !state.geolocation.delayedResolved) {
        pendingRequests.push({ success: success, error: error });
        persist();
        return;
      }
      const position = makePosition();
      if (!position) {
        unavailableLocation(error);
        return;
      }
      if (typeof success === "function") success(position);
    },
    watchPosition(success, error, options) {
      const mode = state.geolocation.mode;
      if (mode === "native") {
        if (nativeGeo) return nativeGeo.watchPosition(success, error, options);
        unavailableLocation(error);
        return 1;
      }
      const id = nextWatchId++;
      if (mode === "denied") {
        denyLocation(error);
        return id;
      }
      watches.set(id, { success: success, error: error });
      if (mode === "delayed" && !state.geolocation.delayedResolved) {
        persist();
        return id;
      }
      const position = makePosition();
      if (!position) {
        unavailableLocation(error);
        return id;
      }
      if (typeof success === "function") success(position);
      return id;
    },
    clearWatch(id) {
      if (state.geolocation.mode === "native") {
        if (nativeGeo) nativeGeo.clearWatch(id);
        return;
      }
      watches.delete(id);
    }
  };

  try {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      get() {
        return geolocation;
      }
    });
  } catch (error) {
    // Leave the browser geolocation in place when it cannot be replaced.
  }

  function notifyWatches(position) {
    watches.forEach((watch) => {
      try {
        if (typeof watch.success === "function") watch.success(position);
      } catch (error) {
        // One watcher must not prevent the others from seeing the fix.
      }
    });
  }

  function syncLegacyAliases() {
    const scope = window;
    scope.__geoMode = state.geolocation.mode;
    scope.__thermometerGeoMode = state.geolocation.mode;
    scope.__resolveLocation = (point) => {
      harness.resolveGeolocation(point && typeof point === "object" ? point : undefined);
    };
    scope.__emitLocation = (latitude, longitude) => {
      harness.emitGeolocation({ latitude: latitude, longitude: longitude });
    };
    scope.__emitThermometerLocation = scope.__emitLocation;
  }

  const harness = {
    configureHandoff(mode) {
      state.handoffMode = mode;
      installHandoff();
      persist();
    },
    configureClipboard(mode) {
      state.clipboardMode = mode;
      persist();
    },
    configureGeolocation(config) {
      const next = config && typeof config === "object" ? config : {};
      const previousMode = state.geolocation.mode;
      if (next.mode) state.geolocation.mode = next.mode;
      if (Object.prototype.hasOwnProperty.call(next, "point")) {
        state.geolocation.point = next.point;
      }
      if (typeof next.accuracy === "number") {
        state.geolocation.accuracy = next.accuracy;
      }
      if (next.mode && (next.mode !== previousMode || next.mode === "delayed")) {
        state.geolocation.delayedResolved = false;
        pendingRequests.length = 0;
      }
      if (next.resetDelayed) state.geolocation.delayedResolved = false;
      syncLegacyAliases();
      persist();
    },
    resolveGeolocation(point) {
      if (point) state.geolocation.point = point;
      state.geolocation.delayedResolved = true;
      const position = makePosition();
      persist();
      if (!position) return;
      const requests = pendingRequests.splice(0, pendingRequests.length);
      requests.forEach((request) => {
        try {
          if (typeof request.success === "function") request.success(position);
        } catch (error) {
          // Keep resolving the remaining pending requests.
        }
      });
      notifyWatches(position);
      syncLegacyAliases();
    },
    emitGeolocation(point) {
      if (!point) return;
      state.geolocation.point = { latitude: point.latitude, longitude: point.longitude };
      state.geolocation.delayedResolved = true;
      const position = makePosition();
      persist();
      if (position) notifyWatches(position);
      syncLegacyAliases();
    },
    snapshot() {
      const lastHandoff = state.handoffCalls.length
        ? state.handoffCalls[state.handoffCalls.length - 1]
        : null;
      const lastClipboard = state.clipboardCalls.length
        ? state.clipboardCalls[state.clipboardCalls.length - 1]
        : null;
      return {
        url: location.href,
        handoff: {
          mode: state.handoffMode,
          supported: state.handoffMode !== "unavailable" && typeof navigator.share === "function",
          calls: state.handoffCalls.slice(),
          last: lastHandoff,
          canShareCalls: state.canShareCalls.slice()
        },
        clipboard: {
          mode: state.clipboardMode,
          supported: state.clipboardMode !== "unavailable" &&
            typeof navigator.clipboard === "object" &&
            Boolean(navigator.clipboard),
          text: state.clipboardText,
          lastText: lastClipboard ? lastClipboard.text : null,
          calls: state.clipboardCalls.slice(),
          last: lastClipboard
        },
        geolocation: {
          mode: state.geolocation.mode,
          point: state.geolocation.point,
          accuracy: state.geolocation.accuracy,
          delayedResolved: Boolean(state.geolocation.delayedResolved),
          pendingRequests: pendingRequests.length,
          watches: watches.size
        }
      };
    }
  };

  installClipboard();
  installHandoff();
  syncLegacyAliases();
  try {
    Object.defineProperty(window, "__tearHarness", {
      configurable: true,
      value: harness
    });
  } catch (error) {
    window.__tearHarness = harness;
  }
})();
`.replace("__TEAR_HARNESS_DEFAULTS__", JSON.stringify(defaults));
}

function requireHarness(page: Page): Promise<void> {
    return page.evaluate(() => {
        if (!window.__tearHarness) {
            throw new Error("Exchange harness is not installed on this page.");
        }
    });
}

export async function setHandoffMode(page: Page, mode: HandoffMode): Promise<void> {
    await requireHarness(page);
    await page.evaluate((mode) => window.__tearHarness?.configureHandoff(mode), mode);
}

export async function setClipboardMode(page: Page, mode: ClipboardMode): Promise<void> {
    await requireHarness(page);
    await page.evaluate((mode) => window.__tearHarness?.configureClipboard(mode), mode);
}

export async function configureGeolocation(
    page: Page,
    config: LocationConfig
): Promise<void> {
    await requireHarness(page);
    await page.evaluate((config) => window.__tearHarness?.configureGeolocation(config), config);
}

export async function resolveGeolocation(page: Page, point?: GeoPoint): Promise<void> {
    await requireHarness(page);
    await page.evaluate((point) => window.__tearHarness?.resolveGeolocation(point), point);
}

export async function emitGeolocation(page: Page, point: GeoPoint): Promise<void> {
    await requireHarness(page);
    await page.evaluate((point) => window.__tearHarness?.emitGeolocation(point), point);
}

export async function readExchange(page: Page): Promise<ExchangeSnapshot> {
    await requireHarness(page);
    return page.evaluate(() => {
        if (!window.__tearHarness) {
            throw new Error("Exchange harness is not installed on this page.");
        }
        return window.__tearHarness.snapshot();
    });
}

/**
 * Validate a deployed-base link. Generated links may be root-relative
 * (`/jetlag-helper/#question=…`), so relative input resolves against the
 * deployed base URL just as it would in the app.
 */
export function deployedUrl(url: string | URL): URL {
    let parsed: URL;
    try {
        parsed = url instanceof URL ? url : new URL(url, MAP_URL.href);
    } catch {
        throw new Error(`Expected a link under the deployed base, got "${String(url)}".`);
    }
    if (parsed.origin !== MAP_URL.origin || !parsed.pathname.startsWith(DEPLOYED_BASE_PATH)) {
        throw new Error(
            `Expected a link under the deployed base ${MAP_URL.origin}${DEPLOYED_BASE_PATH}, ` +
                `got ${parsed.href}.`
        );
    }
    return parsed;
}

export function isDeployedUrl(url: string | URL): boolean {
    try {
        deployedUrl(url);
        return true;
    } catch {
        return false;
    }
}

/** Open a real generated link exactly as written under the deployed base. */
export async function openDeployedUrl(page: Page, url: string | URL): Promise<URL> {
    const target = deployedUrl(url);
    await page.goto(target.href);
    await page.locator(".mapboxgl-canvas").waitFor();
    return target;
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Extract deployed-base links from readable handoff or clipboard text,
 * preserving them as generated (absolute or root-relative).
 */
export function findDeployedLinks(text: string): string[] {
    const relativeBase = escapeRegExp(DEPLOYED_BASE_PATH);
    const pattern = new RegExp(`(?:https?://|${relativeBase})[^\\s<>"'\`]+`, "g");
    const matches = text.match(pattern) ?? [];
    return matches
        .map((candidate) => candidate.replace(/[),.;:!?]+$/u, ""))
        .filter((candidate) => isDeployedUrl(candidate));
}
