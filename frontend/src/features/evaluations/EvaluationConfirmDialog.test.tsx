import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EvaluationConfirmDialog } from "./EvaluationConfirmDialog";

describe("EvaluationConfirmDialog", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/");
    vi.spyOn(window.history, "back").mockImplementation(() => undefined);
  });

  it("展示标题与说明，并响应确认和取消操作", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    render(
      <EvaluationConfirmDialog
        open
        title="确认操作"
        description="请核对当前内容"
        confirmLabel="继续"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "确认操作" });
    expect(dialog).toHaveAccessibleDescription("请核对当前内容");
    expect(within(dialog).getByRole("button", { name: "取消" })).toHaveFocus();

    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    await user.click(within(dialog).getByRole("button", { name: "继续" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("空闲时按 Escape 取消，忙碌时禁止关闭和操作", async () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const { rerender } = render(
      <EvaluationConfirmDialog
        open
        title="确认操作"
        confirmLabel="继续"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);

    rerender(
      <EvaluationConfirmDialog
        open
        title="确认操作"
        confirmLabel="继续"
        busy
        busyMessage="正在处理..."
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    fireEvent.keyDown(document, { key: "Escape" });

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("正在处理...");
    expect(screen.getByRole("button", { name: "取消" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "继续" })).toBeDisabled();

    rerender(
      <EvaluationConfirmDialog
        open={false}
        busy
        title="确认操作"
        confirmLabel="继续"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByRole("dialog", { name: "确认操作" })).toBeInTheDocument();

    rerender(
      <EvaluationConfirmDialog
        open={false}
        title="确认操作"
        confirmLabel="继续"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("展示页面内错误并支持单独禁用确认操作", () => {
    render(
      <EvaluationConfirmDialog
        open
        title="确认操作"
        confirmLabel="确认提交"
        errorMessage="提交失败，请稍后重试"
        confirmDisabled
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "提交失败，请稍后重试",
    );
    expect(screen.getByRole("button", { name: "取消" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "确认提交" })).toBeDisabled();
  });

  it("通过 open 控制显示，退出动画期间保留节点后移除", async () => {
    const { rerender } = render(
      <EvaluationConfirmDialog
        open={false}
        title="确认操作"
        confirmLabel="继续"
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    rerender(
      <EvaluationConfirmDialog
        open
        title="确认操作"
        confirmLabel="继续"
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    expect(
      await screen.findByRole("dialog", { name: "确认操作" }),
    ).toBeInTheDocument();

    rerender(
      <EvaluationConfirmDialog
        open={false}
        title="确认操作"
        confirmLabel="继续"
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    await waitFor(() => {
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    });
  });

  it("减少动态效果时关闭抽屉后立即移除内容", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockReturnValue({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    );
    const { rerender } = render(
      <EvaluationConfirmDialog
        open
        title="确认操作"
        confirmLabel="继续"
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    expect(screen.getByRole("dialog", { name: "确认操作" })).toBeInTheDocument();

    rerender(
      <EvaluationConfirmDialog
        open={false}
        title="确认操作"
        confirmLabel="继续"
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});
