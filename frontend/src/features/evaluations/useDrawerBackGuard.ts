import { useEffect, useRef } from "react";

export const DRAWER_HISTORY_STATE_KEY = "__qfnuDrawerBackGuard";

interface DrawerBackGuardOptions {
  open: boolean;
  busy: boolean;
  onBackClose: () => void;
}

let markerSequence = 0;

function readHistoryState(state: unknown): Record<string, unknown> {
  if (typeof state !== "object" || state === null) {
    return {};
  }
  return state as Record<string, unknown>;
}

function hasMarker(state: unknown, marker: string): boolean {
  return readHistoryState(state)[DRAWER_HISTORY_STATE_KEY] === marker;
}

export function useDrawerBackGuard({
  open,
  busy,
  onBackClose,
}: DrawerBackGuardOptions): void {
  const busyRef = useRef(busy);
  const onBackCloseRef = useRef(onBackClose);
  const markerRef = useRef<string | null>(null);
  busyRef.current = busy;
  onBackCloseRef.current = onBackClose;

  useEffect(() => {
    if (!open) {
      return;
    }

    markerSequence += 1;
    const marker = `${Date.now()}-${markerSequence}`;
    markerRef.current = marker;

    window.history.pushState(
      {
        ...readHistoryState(window.history.state),
        [DRAWER_HISTORY_STATE_KEY]: marker,
      },
      "",
      window.location.href,
    );

    function handlePopState() {
      if (busyRef.current) {
        window.history.pushState(
          {
            ...readHistoryState(window.history.state),
            [DRAWER_HISTORY_STATE_KEY]: marker,
          },
          "",
          window.location.href,
        );
        return;
      }

      markerRef.current = null;
      onBackCloseRef.current();
    }

    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      const activeMarker = markerRef.current;
      markerRef.current = null;
      if (
        activeMarker !== null &&
        hasMarker(window.history.state, activeMarker)
      ) {
        window.history.back();
      }
    };
  }, [open]);
}
