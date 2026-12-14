const ASK_HINT_KEY = "jetlag-helper-ask-hint-dismissed";

/**
 * First-use hint state. Kept out of the saved game so starting a new game does
 * not resurface it, but Clear local data still removes it with every other
 * device record.
 */
export function loadAskHintDismissed(): boolean {
    try {
        return localStorage.getItem(ASK_HINT_KEY) === "1";
    } catch {
        return false;
    }
}

export function saveAskHintDismissed(dismissed: boolean): void {
    try {
        localStorage.setItem(ASK_HINT_KEY, dismissed ? "1" : "0");
    } catch (error) {
        console.error("Failed to save the Ask hint state:", error);
    }
}

export function clearAskHintDismissed(): void {
    try {
        localStorage.removeItem(ASK_HINT_KEY);
    } catch (error) {
        console.error("Failed to clear the Ask hint state:", error);
    }
}
