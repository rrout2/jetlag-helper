import {
    useEffect,
    useId,
    useRef,
    useState,
    type KeyboardEvent,
} from "react";
import { LANDMARK_LAYERS, type MapStatusType } from "../../consts/mapLayers";
import {
    useMediaQuery,
    useNarrowShortViewport,
} from "../../utils/pointPlacement";
import LandmarkCategoryPicker from "./LandmarkCategoryPicker";
import styles from "./panel.module.css";

/** Short phone sheets show a few categories at a time so every choice fits. */
export const COMPACT_CATEGORY_PAGE_SIZE = 4;
export const TINY_CATEGORY_PAGE_SIZE = 2;
export const LANDSCAPE_CATEGORY_PAGE_SIZE = 2;
const TINY_CATEGORY_VIEWPORT_QUERY =
    "(max-width: 719px) and (max-height: 600px), (max-width: 340px)";
const SHORT_LANDSCAPE_CATEGORY_QUERY =
    "(max-height: 480px) and (orientation: landscape)";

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
    const [page, setPage] = useState(0);
    const narrowShort = useNarrowShortViewport();
    const shortLandscape = useMediaQuery(SHORT_LANDSCAPE_CATEGORY_QUERY);
    const paged = narrowShort || shortLandscape;
    const tiny = useMediaQuery(TINY_CATEGORY_VIEWPORT_QUERY);
    const pageSize = shortLandscape
        ? LANDSCAPE_CATEGORY_PAGE_SIZE
        : tiny
            ? TINY_CATEGORY_PAGE_SIZE
            : COMPACT_CATEGORY_PAGE_SIZE;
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
    const pageCount = paged
        ? Math.max(1, Math.ceil(matches.length / pageSize))
        : 1;
    const currentPage = Math.min(page, pageCount - 1);
    const visible = paged
        ? matches.slice(
            currentPage * pageSize,
            (currentPage + 1) * pageSize
        )
        : matches;
    const statusText = needle === ""
        ? ""
        : matches.length === 0
            ? `No categories match “${trimmedQuery}”. Clear the search to see all ${LANDMARK_LAYERS.length} categories.`
            : `${matches.length} of ${LANDMARK_LAYERS.length} categories shown`;

    useEffect(() => {
        setPage(0);
    }, [query, pageSize]);

    function clearSearch() {
        setPage(0);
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
        <div className={styles.categorySearch} data-testid="matching-category-search-wrap">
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
                    onChange={(event) => {
                        setPage(0);
                        setQuery(event.target.value);
                    }}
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
                options={visible}
                values={values}
                onToggle={onToggle}
                testId="matching-category"
            />
            {paged && pageCount > 1 && (
                <div
                    className={styles.categoryPager}
                    data-testid="matching-category-pager"
                >
                    <button
                        type="button"
                        className={styles.categoryPagerButton}
                        disabled={currentPage === 0}
                        onClick={() => setPage((current) => Math.max(0, current - 1))}
                        aria-label="Previous categories"
                        data-testid="matching-category-prev"
                    >
                        Previous
                    </button>
                    <span
                        className={styles.categoryPagerStatus}
                        aria-live="polite"
                        data-testid="matching-category-page"
                    >
                        {currentPage + 1} / {pageCount}
                    </span>
                    <button
                        type="button"
                        className={styles.categoryPagerButton}
                        disabled={currentPage >= pageCount - 1}
                        onClick={() =>
                            setPage((current) => Math.min(pageCount - 1, current + 1))
                        }
                        aria-label="More categories"
                        data-testid="matching-category-next"
                    >
                        More
                    </button>
                </div>
            )}
        </div>
    );
}
