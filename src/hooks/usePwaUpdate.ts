import { useCallback, useEffect, useRef, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";

import {
    monitorPwaUpdates,
    PWA_UPDATE_ACTIVATION_TIMEOUT_MS,
    PWA_UPDATE_DEFER_COOLDOWN_MS,
} from "../utils/pwaUpdate";

export {
    PWA_UPDATE_ACTIVATION_TIMEOUT_MS,
    PWA_UPDATE_DEFER_COOLDOWN_MS,
} from "../utils/pwaUpdate";

export type PwaUpdateOptions = {
    /** Persist any pending local work before the accepted update reloads. */
    beforeApply?: () => void;
};

export type PwaUpdateRecovery = "retry" | "reload";

export type PwaUpdateState = {
    promptVisible: boolean;
    updating: boolean;
    error: string | null;
    recovery: PwaUpdateRecovery | null;
    applyUpdate: () => Promise<void>;
    deferUpdate: () => void;
    reloadPage: () => void;
};

/**
 * Owns the user-controlled service-worker update flow: prompt only for an
 * update (never a first install), keep a deferred worker waiting, and activate
 * it only when the player accepts. Workbox reloads the page once the waiting
 * worker takes control.
 */
export function usePwaUpdate(options: PwaUpdateOptions = {}): PwaUpdateState {
    const beforeApplyRef = useRef(options.beforeApply);
    beforeApplyRef.current = options.beforeApply;
    const [registration, setRegistration] =
        useState<ServiceWorkerRegistration | null>(null);
    const [deferred, setDeferred] = useState(false);
    const [updating, setUpdating] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [recovery, setRecovery] = useState<PwaUpdateRecovery | null>(null);
    const updatingRef = useRef(false);
    const activationTimeoutRef = useRef<number | null>(null);
    const activationAttemptRef = useRef(0);
    const deferredUntilRef = useRef<number | null>(null);

    const clearActivationTimeout = useCallback(() => {
        if (activationTimeoutRef.current === null) return;
        window.clearTimeout(activationTimeoutRef.current);
        activationTimeoutRef.current = null;
    }, []);

    useEffect(() => {
        return () => clearActivationTimeout();
    }, [clearActivationTimeout]);

    const {
        needRefresh: [needRefresh],
        updateServiceWorker,
    } = useRegisterSW({
        immediate: true,
        onNeedRefresh() {
            // A newer release replaces a deferred worker: prompt again.
            activationAttemptRef.current += 1;
            clearActivationTimeout();
            deferredUntilRef.current = null;
            setDeferred(false);
            setUpdating(false);
            updatingRef.current = false;
            setError(null);
            setRecovery(null);
        },
        onRegisteredSW(_swScriptUrl, registered) {
            setRegistration(registered ?? null);
        },
        onRegisterError(registerError) {
            console.error("Service worker registration failed:", registerError);
        },
    });

    useEffect(() => {
        if (!registration) return;
        const monitor = monitorPwaUpdates(registration);
        return () => monitor.dispose();
    }, [registration]);

    useEffect(() => {
        const reofferDeferredUpdate = () => {
            if (!needRefresh || document.visibilityState !== "visible") return;
            const deferredUntil = deferredUntilRef.current;
            if (deferredUntil === null) return;
            if (Date.now() - deferredUntil < PWA_UPDATE_DEFER_COOLDOWN_MS) return;
            deferredUntilRef.current = null;
            setDeferred(false);
        };
        const handleVisibilityChange = () => {
            if (document.visibilityState === "visible") reofferDeferredUpdate();
        };
        document.addEventListener("visibilitychange", handleVisibilityChange);
        window.addEventListener("focus", reofferDeferredUpdate);
        window.addEventListener("pageshow", reofferDeferredUpdate);
        return () => {
            document.removeEventListener("visibilitychange", handleVisibilityChange);
            window.removeEventListener("focus", reofferDeferredUpdate);
            window.removeEventListener("pageshow", reofferDeferredUpdate);
        };
    }, [needRefresh]);

    const applyUpdate = useCallback(async () => {
        if (updatingRef.current) return;
        const attempt = activationAttemptRef.current + 1;
        activationAttemptRef.current = attempt;
        updatingRef.current = true;
        setUpdating(true);
        setError(null);
        setRecovery(null);
        clearActivationTimeout();
        activationTimeoutRef.current = window.setTimeout(() => {
            activationTimeoutRef.current = null;
            if (
                !updatingRef.current ||
                activationAttemptRef.current !== attempt
            ) {
                return;
            }
            updatingRef.current = false;
            setUpdating(false);
            setError("Update didn’t finish. Reload to complete it.");
            setRecovery("reload");
        }, PWA_UPDATE_ACTIVATION_TIMEOUT_MS);
        try {
            beforeApplyRef.current?.();
            await updateServiceWorker(true);
        } catch (updateError) {
            if (
                !updatingRef.current ||
                activationAttemptRef.current !== attempt
            ) {
                return;
            }
            console.error("Couldn’t activate the new app version:", updateError);
            clearActivationTimeout();
            updatingRef.current = false;
            setUpdating(false);
            setError("Update failed. Try again.");
            setRecovery("retry");
        }
    }, [clearActivationTimeout, updateServiceWorker]);

    const deferUpdate = useCallback(() => {
        if (updatingRef.current) return;
        deferredUntilRef.current = Date.now();
        setDeferred(true);
        setError(null);
        setRecovery(null);
    }, []);

    const reloadPage = useCallback(() => {
        activationAttemptRef.current += 1;
        clearActivationTimeout();
        updatingRef.current = false;
        setUpdating(false);
        setError(null);
        setRecovery(null);
        beforeApplyRef.current?.();
        window.location.reload();
    }, [clearActivationTimeout]);

    return {
        promptVisible: needRefresh && !deferred,
        updating,
        error,
        recovery,
        applyUpdate,
        deferUpdate,
        reloadPage,
    };
}
