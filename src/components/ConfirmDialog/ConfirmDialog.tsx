import type { ReactNode } from "react";
import {
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
} from "@mui/material";
import styles from "./ConfirmDialog.module.css";

export type ConfirmDialogProps = {
    open: boolean;
    title: string;
    message: ReactNode;
    confirmLabel: string;
    cancelLabel?: string;
    cancelTestId: string;
    confirmTestId: string;
    dialogTestId?: string;
    onCancel: () => void;
    onConfirm: () => void;
};

/**
 * Destructive-action confirmation in the shared Seeker Field Kit dialog style.
 * Cancel is the default action; confirming is the only path that removes data.
 */
export default function ConfirmDialog({
    open,
    title,
    message,
    confirmLabel,
    cancelLabel = "Cancel",
    cancelTestId,
    confirmTestId,
    dialogTestId,
    onCancel,
    onConfirm,
}: ConfirmDialogProps) {
    return (
        <Dialog
            open={open}
            onClose={onCancel}
            slotProps={{ paper: { className: styles.panel } }}
            data-testid={dialogTestId}
        >
            <DialogTitle>{title}</DialogTitle>
            <DialogContent>
                <DialogContentText>{message}</DialogContentText>
            </DialogContent>
            <DialogActions>
                <Button data-testid={cancelTestId} onClick={onCancel}>
                    {cancelLabel}
                </Button>
                <Button
                    data-testid={confirmTestId}
                    color="error"
                    className={styles.danger}
                    variant="contained"
                    onClick={onConfirm}
                >
                    {confirmLabel}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
