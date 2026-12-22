const paths = {
    map: "M12 21s7-5.4 7-11a7 7 0 1 0-14 0c0 5.6 7 11 7 11Zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
    location: "M12 2v3m0 14v3M2 12h3m14 0h3M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
    check: "m5 12.5 4.5 4.5L19 7.5",
    chevronDown: "m6 9 6 6 6-6",
    next: "M5 12h14m-6-6 6 6-6 6",
    clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3 2",
    target: "M12 3v3m0 12v3M3 12h3m12 0h3m-6 4a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
    save: "M5 4h11l3 3v13H5V4Zm3 0v6h7V4M8 16h8",
    answer: "M5 12.5 9.5 17 19 7.5",
    pick: "M12 3v18M3 12h18",
};

export type ActionIconName = keyof typeof paths;

/** Compact line icon paired with a short label inside guided step actions. */
export default function ActionIcon({ name }: { name: ActionIconName }) {
    return (
        <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            <path d={paths[name]} />
        </svg>
    );
}
