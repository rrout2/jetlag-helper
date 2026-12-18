import assert from "node:assert/strict";
import test from "node:test";

import {
    HANDOFF_COPY_FAILED,
    HANDOFF_PREPARE_FAILED,
    HANDOFF_UNAVAILABLE,
    createBrowserHandoffAdapters,
    createTextHandoffController,
    type TextHandoffDeps,
} from "../src/utils/textHandoff.ts";

const MESSAGE = "Radar · 1 mi\nhttps://example.test/jetlag-helper/#q=question-1";
const REVISED_MESSAGE = "Thermometer · Hotter\nhttps://example.test/jetlag-helper/#a=question-2";
const FALLBACK_MESSAGE = "Couldn’t prepare the message. Try again.";

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((done, fail) => {
        resolve = done;
        reject = fail;
    });
    return { promise, resolve, reject };
}

async function waitFor(predicate: () => boolean): Promise<void> {
    for (let attempt = 0; attempt < 50; attempt++) {
        if (predicate()) return;
        await Promise.resolve();
    }
    assert.fail("condition was not reached");
}

function abortError(): Error {
    const error = new Error("The share sheet was dismissed.");
    error.name = "AbortError";
    return error;
}

test("share prepares the message before checking or opening handoff and passes only that text", async () => {
    const prepared = deferred<string>();
    const events: string[] = [];
    const opened: unknown[][] = [];
    const checked: unknown[][] = [];
    const controller = createTextHandoffController(
        {
            prepare: () => {
                events.push("prepare");
                return prepared.promise;
            },
            canHandoff: (...args: unknown[]) => {
                checked.push(args);
                events.push(`can:${String(args[0])}`);
                return true;
            },
            openHandoff: (...args: unknown[]) => {
                opened.push(args);
                events.push(`open:${String(args[0])}`);
                return Promise.resolve();
            },
            copyText: () => Promise.resolve(),
        } as TextHandoffDeps,
        "question-1"
    );

    const action = controller.share();
    assert.equal(controller.getState().phase, "preparing");
    assert.equal(controller.getState().message, null);
    assert.deepEqual(opened, []);
    assert.deepEqual(checked, []);

    prepared.resolve(MESSAGE);
    await action;

    assert.deepEqual(events, ["prepare", `can:${MESSAGE}`, `open:${MESSAGE}`]);
    assert.deepEqual(checked, [[MESSAGE]]);
    assert.deepEqual(opened, [[MESSAGE]]);
    assert.deepEqual(controller.getState(), {
        phase: "idle",
        message: MESSAGE,
        copied: false,
        fallback: null,
        error: null,
        focusMessage: 0,
    });
});

test("a failed prepare surfaces an error without exposing the message or calling a share boundary", async () => {
    const checked: string[] = [];
    const opened: string[] = [];
    const copied: string[] = [];
    const controller = createTextHandoffController(
        {
            prepare: () => Promise.reject(new Error("Couldn’t save the question.")),
            canHandoff: (text) => {
                checked.push(text);
                return true;
            },
            openHandoff: async (text) => {
                opened.push(text);
            },
            copyText: async (text) => {
                copied.push(text);
            },
        },
        "question-1"
    );

    await controller.share();

    assert.deepEqual(controller.getState(), {
        phase: "idle",
        message: null,
        copied: false,
        fallback: null,
        error: "Couldn’t save the question.",
        focusMessage: 0,
    });
    assert.deepEqual(checked, []);
    assert.deepEqual(opened, []);
    assert.deepEqual(copied, []);
});

test("an empty preparation or a failure without a readable reason uses the fallback error", async () => {
    const empty = createTextHandoffController(
        {
            prepare: () => "   ",
            canHandoff: () => true,
            openHandoff: async () => {},
            copyText: async () => {},
        },
        "question-1"
    );
    await empty.copy();
    assert.equal(empty.getState().error, FALLBACK_MESSAGE);
    assert.equal(empty.getState().message, null);

    const rejected = createTextHandoffController(
        {
            prepare: () => Promise.reject("storage blocked"),
            canHandoff: () => true,
            openHandoff: async () => {},
            copyText: async () => {},
        },
        "question-1"
    );
    await rejected.copy();
    assert.equal(rejected.getState().error, HANDOFF_PREPARE_FAILED);
    assert.equal(rejected.getState().fallback, null);
});

test("copy prepares the same message and shows Copied only after clipboard success", async () => {
    const prepared = deferred<string>();
    const clipboard = deferred<void>();
    const copied: unknown[][] = [];
    let copyStarted = false;
    let prepareCalls = 0;
    const controller = createTextHandoffController(
        {
            prepare: () => {
                prepareCalls++;
                return prepared.promise;
            },
            canHandoff: () => true,
            openHandoff: async () => {},
            copyText: (...args: unknown[]) => {
                copied.push(args);
                copyStarted = true;
                return clipboard.promise;
            },
        } as TextHandoffDeps,
        "question-1"
    );

    const action = controller.copy();
    assert.equal(controller.getState().copied, false);
    prepared.resolve(MESSAGE);
    await waitFor(() => copyStarted);

    assert.equal(controller.getState().phase, "copying");
    assert.equal(controller.getState().copied, false);
    assert.deepEqual(copied, [[MESSAGE]]);

    clipboard.resolve();
    await action;

    assert.deepEqual(controller.getState(), {
        phase: "idle",
        message: MESSAGE,
        copied: true,
        fallback: null,
        error: null,
        focusMessage: 0,
    });
    assert.equal(prepareCalls, 1);
});

test("a clipboard failure reveals the full message with a focus request and can be retried", async () => {
    let failCopy = true;
    const copied: string[] = [];
    let prepareCalls = 0;
    const controller = createTextHandoffController(
        {
            prepare: () => {
                prepareCalls++;
                return MESSAGE;
            },
            canHandoff: () => true,
            openHandoff: async () => {},
            copyText: async (text) => {
                copied.push(text);
                if (failCopy) throw new Error("clipboard denied");
            },
        },
        "question-1"
    );

    await controller.copy();

    assert.deepEqual(controller.getState(), {
        phase: "idle",
        message: MESSAGE,
        copied: false,
        fallback: "copy-failed",
        error: null,
        focusMessage: 1,
    });
    assert.deepEqual(copied, [MESSAGE]);

    failCopy = false;
    await controller.copy();

    assert.equal(controller.getState().copied, true);
    assert.equal(controller.getState().fallback, null);
    assert.equal(controller.getState().message, MESSAGE);
    assert.equal(prepareCalls, 1);
    assert.deepEqual(copied, [MESSAGE, MESSAGE]);
});

test("a known unavailable handoff persists before showing the selectable fallback and keeps copy available", async () => {
    const prepared = deferred<string>();
    let prepareCalls = 0;
    let openCalls = 0;
    let checked: string[] = [];
    const copied: string[] = [];
    const controller = createTextHandoffController(
        {
            prepare: () => {
                prepareCalls++;
                return prepared.promise;
            },
            canHandoff: (text) => {
                checked = [...checked, text];
                return false;
            },
            openHandoff: async () => {
                openCalls++;
            },
            copyText: async (text) => {
                copied.push(text);
            },
        },
        "question-1"
    );

    const action = controller.share();
    assert.equal(controller.getState().phase, "preparing");
    assert.equal(controller.getState().message, null);
    assert.equal(controller.getState().fallback, null);

    prepared.resolve(MESSAGE);
    await action;

    assert.deepEqual(checked, [MESSAGE]);
    assert.equal(openCalls, 0);
    assert.deepEqual(controller.getState(), {
        phase: "idle",
        message: MESSAGE,
        copied: false,
        fallback: "unavailable",
        error: null,
        focusMessage: 1,
    });

    await controller.copy();
    assert.equal(controller.getState().copied, true);
    assert.equal(controller.getState().fallback, null);
    assert.deepEqual(copied, [MESSAGE]);
    assert.equal(prepareCalls, 1);
});

test("returning from handoff or cancelling it leaves controls available without a status claim", async () => {
    const opened: string[] = [];
    let outcome: "resolve" | "abort" = "resolve";
    let prepareCalls = 0;
    const controller = createTextHandoffController(
        {
            prepare: () => {
                prepareCalls++;
                return MESSAGE;
            },
            canHandoff: () => true,
            openHandoff: async (text) => {
                opened.push(text);
                if (outcome === "abort") throw abortError();
            },
            copyText: async () => {},
        },
        "question-1"
    );

    await controller.share();
    assert.deepEqual(controller.getState(), {
        phase: "idle",
        message: MESSAGE,
        copied: false,
        fallback: null,
        error: null,
        focusMessage: 0,
    });

    outcome = "abort";
    await controller.share();
    assert.deepEqual(controller.getState(), {
        phase: "idle",
        message: MESSAGE,
        copied: false,
        fallback: null,
        error: null,
        focusMessage: 0,
    });
    assert.deepEqual(opened, [MESSAGE, MESSAGE]);
    assert.equal(prepareCalls, 1);
});

test("sharing again reuses the prepared message instead of preparing another link", async () => {
    const opened: string[] = [];
    let prepareCalls = 0;
    const controller = createTextHandoffController(
        {
            prepare: () => {
                prepareCalls++;
                return MESSAGE;
            },
            canHandoff: () => true,
            openHandoff: async (text) => {
                opened.push(text);
            },
            copyText: async () => {},
        },
        "question-1"
    );

    await controller.share();
    await controller.share();

    assert.equal(prepareCalls, 1);
    assert.deepEqual(opened, [MESSAGE, MESSAGE]);
});

test("changing the confirmed answer or selected question resets every status and prepares fresh", async () => {
    const messages = [MESSAGE, REVISED_MESSAGE];
    const copied: string[] = [];
    let prepareCalls = 0;
    let failFirstCopy = true;
    const controller = createTextHandoffController(
        {
            prepare: () => {
                const message = messages[Math.min(prepareCalls, messages.length - 1)];
                prepareCalls++;
                return message;
            },
            canHandoff: () => true,
            openHandoff: async () => {},
            copyText: async (text) => {
                copied.push(text);
                if (failFirstCopy) {
                    failFirstCopy = false;
                    throw new Error("clipboard denied");
                }
            },
        },
        "question-1"
    );

    await controller.copy();
    assert.equal(controller.getState().fallback, "copy-failed");
    assert.equal(controller.getState().focusMessage, 1);

    controller.setSubjectKey("question-2");
    assert.deepEqual(controller.getState(), {
        phase: "idle",
        message: null,
        copied: false,
        fallback: null,
        error: null,
        focusMessage: 1,
    });

    await controller.copy();
    assert.equal(controller.getState().copied, true);
    assert.equal(controller.getState().message, REVISED_MESSAGE);
    assert.equal(prepareCalls, 2);
    assert.deepEqual(copied, [MESSAGE, REVISED_MESSAGE]);

    controller.setSubjectKey("question-3");
    assert.equal(controller.getState().copied, false);
    assert.equal(controller.getState().message, null);
});

test("changing the subject cancels an in-flight prepare so its link is never exposed", async () => {
    const prepared = deferred<string>();
    const opened: string[] = [];
    const copied: string[] = [];
    let prepareCalls = 0;
    const controller = createTextHandoffController(
        {
            prepare: () => {
                prepareCalls++;
                return prepared.promise;
            },
            canHandoff: () => true,
            openHandoff: async (text) => {
                opened.push(text);
            },
            copyText: async (text) => {
                copied.push(text);
            },
        },
        "question-1"
    );

    const action = controller.share();
    assert.equal(controller.getState().phase, "preparing");
    controller.setSubjectKey("question-2");
    assert.equal(controller.getState().phase, "idle");

    prepared.resolve(MESSAGE);
    await action;

    assert.deepEqual(controller.getState(), {
        phase: "idle",
        message: null,
        copied: false,
        fallback: null,
        error: null,
        focusMessage: 0,
    });
    assert.deepEqual(opened, []);
    assert.deepEqual(copied, []);
    assert.equal(prepareCalls, 1);
});

test("changing the subject ignores a pending copy or handoff result for the previous subject", async () => {
    const clipboard = deferred<void>();
    const handoff = deferred<void>();
    let message = MESSAGE;
    const controller = createTextHandoffController(
        {
            prepare: () => message,
            canHandoff: () => true,
            openHandoff: () => handoff.promise,
            copyText: () => clipboard.promise,
        },
        "question-1"
    );

    const copyAction = controller.copy();
    await waitFor(() => controller.getState().phase === "copying");
    controller.setSubjectKey("question-2");
    clipboard.resolve();
    await copyAction;
    assert.equal(controller.getState().copied, false);
    assert.equal(controller.getState().message, null);

    message = REVISED_MESSAGE;
    const shareAction = controller.share();
    await waitFor(() => controller.getState().phase === "sharing");
    controller.setSubjectKey("question-3");
    handoff.resolve();
    await shareAction;
    assert.equal(controller.getState().phase, "idle");
    assert.equal(controller.getState().message, null);
    assert.equal(controller.getState().fallback, null);
});

test("browser adapters send only the explicit message text through share and clipboard", async () => {
    const shared: ShareData[] = [];
    const clipboard: string[] = [];
    const adapters = createBrowserHandoffAdapters({
        share: async (data) => {
            shared.push(data);
        },
        canShare: (data) => data.text === MESSAGE,
        clipboard: {
            writeText: async (text) => {
                clipboard.push(text);
            },
        },
    });

    assert.equal(adapters.canHandoff(MESSAGE), true);
    assert.equal(adapters.canHandoff(REVISED_MESSAGE), false);
    await adapters.openHandoff(MESSAGE);
    await adapters.copyText(MESSAGE);

    assert.deepEqual(shared, [{ text: MESSAGE }]);
    assert.deepEqual(clipboard, [MESSAGE]);
});

test("browser adapters report a known unavailable handoff and reject missing or throwing clipboard", async () => {
    const missing = createBrowserHandoffAdapters({});
    assert.equal(missing.canHandoff(MESSAGE), false);
    await assert.rejects(missing.openHandoff(MESSAGE));
    await assert.rejects(missing.copyText(MESSAGE));

    const rejectedCanShare = createBrowserHandoffAdapters({
        share: async () => {},
        canShare: () => {
            throw new Error("unsupported");
        },
    });
    assert.equal(rejectedCanShare.canHandoff(MESSAGE), false);
    assert.equal(rejectedCanShare.canHandoff(""), false);

    const rejectedClipboard = createBrowserHandoffAdapters({
        clipboard: {
            writeText: async () => {
                throw new Error("permission denied");
            },
        },
    });
    await assert.rejects(rejectedClipboard.copyText(MESSAGE));
});

test("the fallback copy names the copy failure and the unavailable handoff explicitly", () => {
    assert.equal(HANDOFF_COPY_FAILED.includes("Couldn’t copy automatically"), true);
    assert.equal(HANDOFF_UNAVAILABLE.includes("messaging app"), true);
});
