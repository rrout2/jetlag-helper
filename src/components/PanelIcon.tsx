const paths = {
    radar: "M12 12 20 4M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5M12 12h.01",
    matching: "M9 9V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-4M5 9h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z",
    thermometer: "M9 13V5a3 3 0 0 1 6 0v8a5 5 0 1 1-6 0ZM12 9v8m6-12h2m-2 4h1",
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
