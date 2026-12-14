/**
 * One reader for the app's JSON records in local storage. Loaders still own
 * their field validation; this only guarantees a missing, malformed or
 * non-object record is reported the same way everywhere.
 */

export function readStoredJson(key: string): unknown {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        return JSON.parse(raw);
    } catch (error) {
        console.error(`Failed to read ${key}:`, error);
        return null;
    }
}

/** Read a record that must be a JSON object, not an array or scalar. */
export function readStoredRecord(key: string): Record<string, unknown> | null {
    const value = readStoredJson(key);
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}
