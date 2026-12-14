const ASK_HINT_KEY = "jetlag-helper-ask-hint-dismissed";

/** First-use hint state. Kept out of the saved game so clearing play does not resurface it. */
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
