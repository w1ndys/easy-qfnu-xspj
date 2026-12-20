import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import styles from "./EvaluationConfirmDialog.module.css";
import { useDrawerBackGuard } from "./useDrawerBackGuard";

const TRANSITION_DURATION_MS = 180;

interface EvaluationConfirmDialogProps {
  open: boolean;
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

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function EvaluationConfirmDialog({
  open,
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
  const [rendered, setRendered] = useState(open);
  const [visible, setVisible] = useState(open);
  const renderedRef = useRef(open);

  useEffect(() => {
    if (open) {
      renderedRef.current = true;
      setRendered(true);
      const frame = window.requestAnimationFrame(() => {
        setVisible(true);
      });
      return () => {
        window.cancelAnimationFrame(frame);
      };
    }

    if (busy) {
      return;
    }

    setVisible(false);
    if (!renderedRef.current) {
      return;
    }
    if (prefersReducedMotion()) {
      renderedRef.current = false;
      setRendered(false);
      return;
    }

    const timer = window.setTimeout(() => {
      renderedRef.current = false;
      setRendered(false);
    }, TRANSITION_DURATION_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [busy, open]);

  useEffect(() => {
    if (!open || !rendered || busy) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onCancel();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [busy, onCancel, open, rendered]);

  useDrawerBackGuard({
    open: open || (busy && rendered),
    busy,
    onBackClose: onCancel,
  });

  if (!rendered) {
    return null;
  }

  return (
    <div
      className={`${styles.backdrop} ${visible ? styles.visible : ""}`}
      aria-hidden={!visible}
    >
      <div
        className={`${styles.dialog} ${visible ? styles.dialogVisible : ""}`}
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
