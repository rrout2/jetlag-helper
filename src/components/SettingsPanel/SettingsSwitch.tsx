import { FormControlLabel, Switch } from "@mui/material";
import styles from "./SettingsPanel.module.css";

export default function SettingsSwitch({
    label,
    checked,
    onChange,
    testId,
}: {
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
    testId: string;
}) {
    return (
        <FormControlLabel
            className={styles.switchLabel}
            data-testid={testId}
            label={label}
            labelPlacement="start"
            control={
                <Switch
                    checked={checked}
                    onChange={(event) => onChange(event.target.checked)}
                    slotProps={{ input: { role: "switch" } }}
                />
            }
        />
    );
}
