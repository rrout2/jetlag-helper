import {
    useId,
    useRef,
    useState,
    type KeyboardEvent,
} from "react";
import { LANDMARK_LAYERS, type MapStatusType } from "../../consts/mapLayers";
import LandmarkCategoryPicker from "./LandmarkCategoryPicker";
import styles from "./panel.module.css";

export type MatchingCategorySearchProps = {
    values: readonly MapStatusType[];
    onToggle: (value: MapStatusType) => void;
};

/**
 * Live, case-insensitive filter over the matching categories. Filtering only
 * changes which buttons are visible; the active question keeps its category,
 * point, override and preview.
 */
export default function MatchingCategorySearch({
    values,
    onToggle,
}: MatchingCategorySearchProps) {
    const [query, setQuery] = useState("");
    const inputRef = useRef<HTMLInputElement>(null);
    const inputId = useId();
    const statusId = useId();
    const groupId = useId();
    const trimmedQuery = query.trim();
    const needle = trimmedQuery.toLowerCase();
    const matches = needle === ""
        ? LANDMARK_LAYERS
        : LANDMARK_LAYERS.filter(({ label }) =>
            label.toLowerCase().includes(needle)
        );
    const statusText = needle === ""
        ? ""
        : matches.length === 0
            ? `No categories match “${trimmedQuery}”. Clear the search to see all ${LANDMARK_LAYERS.length} categories.`
            : `${matches.length} of ${LANDMARK_LAYERS.length} categories shown`;

    function clearSearch() {
        setQuery("");
        inputRef.current?.focus();
    }

    function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
        if (event.key === "Escape" && query !== "") {
            event.preventDefault();
            setQuery("");
        }
    }

    return (
        <div className={styles.categorySearch}>
            <label className={styles.categorySearchLabel} htmlFor={inputId}>
                Search categories
            </label>
            <div className={styles.categorySearchField}>
                <input
                    ref={inputRef}
                    id={inputId}
                    type="search"
                    className={styles.categorySearchInput}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Type a category"
                    aria-controls={groupId}
                    aria-describedby={statusId}
                    autoComplete="off"
                    spellCheck={false}
                    data-testid="matching-category-search"
                />
                {query !== "" && (
                    <button
                        type="button"
                        className={styles.categorySearchClear}
                        aria-label="Clear category search"
                        onClick={clearSearch}
                        data-testid="matching-category-search-clear"
                    >
                        Clear
                    </button>
                )}
            </div>
            <p
                id={statusId}
                className={styles.categorySearchStatus}
                role="status"
                aria-live="polite"
                data-testid="matching-category-search-status"
            >
                {statusText}
            </p>
            <LandmarkCategoryPicker
                id={groupId}
                options={matches}
                values={values}
                onToggle={onToggle}
                testId="matching-category"
            />
        </div>
    );
}
