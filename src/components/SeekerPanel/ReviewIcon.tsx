const paths = {
    check: "M5 12.5 10 17.5 19 6.5",
    cross: "M6 6l12 12M18 6 6 18",
    map: "M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20ZM9 4v13.5M15 6.5V20",
    record: "M5 5h14v14H5ZM8.5 12l2.5 2.5 4.5-5",
    edit: "M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4",
    trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
    back: "M20 12H4m7-7-7 7 7 7",
    next: "M5 12h14m-7-7 7 7-7 7",
};

export type ReviewIconName = keyof typeof paths;

/** Small icon set for the guided answer controls. Always decorative. */
export default function ReviewIcon({ name }: { name: ReviewIconName }) {
    return (
        <svg
            aria-hidden="true"
            width="20"
            height="20"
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
