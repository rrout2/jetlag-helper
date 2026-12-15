const paths = {
    back: "M20 12H4m7-7-7 7 7 7",
    collapse: "M5 8.5 12 15.5 19 8.5",
    expand: "M5 15.5 12 8.5 19 15.5",
    close: "M5 5 19 19M19 5 5 19",
};

export default function PanelIcon({ name }: { name: keyof typeof paths }) {
    return (
        <svg
            aria-hidden="true"
            width="22"
            height="22"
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
