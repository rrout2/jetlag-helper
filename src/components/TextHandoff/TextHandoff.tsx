import { useTextHandoff, type TextHandoffProps } from "./useTextHandoff";

export type { TextHandoffProps } from "./useTextHandoff";

export default function TextHandoff(props: TextHandoffProps) {
    return useTextHandoff(props);
}
