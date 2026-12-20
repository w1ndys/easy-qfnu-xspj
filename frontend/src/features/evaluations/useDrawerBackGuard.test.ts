import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DRAWER_HISTORY_STATE_KEY,
  useDrawerBackGuard,
} from "./useDrawerBackGuard";

describe("useDrawerBackGuard", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/evaluations/0");
    vi.spyOn(window.history, "back").mockImplementation(() => undefined);
  });

  it("打开时写入同 URL 标记，主动关闭时移除历史项", () => {
    const onBackClose = vi.fn();
    const { rerender, unmount } = renderHook(
      ({ open, busy }) =>
        useDrawerBackGuard({ open, busy, onBackClose }),
      { initialProps: { open: false, busy: false } },
    );

    rerender({ open: true, busy: false });
    const marker = (window.history.state as Record<string, unknown>)[
      DRAWER_HISTORY_STATE_KEY
    ];
    expect(marker).toEqual(expect.any(String));
    expect(window.location.pathname).toBe("/evaluations/0");

    rerender({ open: false, busy: false });
    expect(window.history.back).toHaveBeenCalledTimes(1);
    expect(onBackClose).not.toHaveBeenCalled();
    unmount();
  });

  it("空闲时系统返回只关闭抽屉，不额外移除历史项", () => {
    const onBackClose = vi.fn();
    const { rerender } = renderHook(
      ({ open, busy }) =>
        useDrawerBackGuard({ open, busy, onBackClose }),
      { initialProps: { open: false, busy: false } },
    );
    rerender({ open: true, busy: false });

    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(onBackClose).toHaveBeenCalledTimes(1);

    rerender({ open: false, busy: false });
    expect(window.history.back).not.toHaveBeenCalled();
  });

  it("忙碌时系统返回会重写标记并阻止关闭", () => {
    const onBackClose = vi.fn();
    const { rerender } = renderHook(
      ({ open, busy }) =>
        useDrawerBackGuard({ open, busy, onBackClose }),
      { initialProps: { open: false, busy: false } },
    );
    rerender({ open: true, busy: true });
    const marker = (window.history.state as Record<string, unknown>)[
      DRAWER_HISTORY_STATE_KEY
    ];

    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    expect(onBackClose).not.toHaveBeenCalled();
    expect(
      (window.history.state as Record<string, unknown>)[
        DRAWER_HISTORY_STATE_KEY
      ],
    ).toBe(marker);

    rerender({ open: true, busy: false });
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(onBackClose).toHaveBeenCalledTimes(1);
  });
});
