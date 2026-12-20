import { useEffect, useId, type ReactNode } from "react";
import styles from "./EvaluationConfirmDialog.module.css";

interface EvaluationConfirmDialogProps {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  cancelLabel?: string;
  confirmLabel: string;
  busy?: boolean;
  busyMessage?: string;
  errorMessage?: string;
  confirmDisabled?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function EvaluationConfirmDialog({
  title,
  description,
  children,
  cancelLabel = "取消",
  confirmLabel,
  busy = false,
  busyMessage = "",
  errorMessage = "",
  confirmDisabled = false,
  onCancel,
  onConfirm,
}: EvaluationConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        onCancel();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [busy, onCancel]);

  return (
    <div className={styles.backdrop}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
      >
        <h2 className={styles.title} id={titleId}>
          {title}
        </h2>
        {busy && busyMessage ? (
          <p className={styles.busyMessage} role="status" aria-live="polite">
            {busyMessage}
          </p>
        ) : null}
        <div className={styles.content}>
          {description ? (
            <p className={styles.description} id={descriptionId}>
              {description}
            </p>
          ) : null}
          {children}
        </div>
        {errorMessage ? (
          <p className={styles.errorMessage} role="alert">
            {errorMessage}
          </p>
        ) : null}
        <div className={styles.actions}>
          <button
            className={styles.button}
            type="button"
            autoFocus
            disabled={busy}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            className={`${styles.button} ${styles.primaryButton}`}
            type="button"
            disabled={busy || confirmDisabled}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
