import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EvaluationConfirmDialog } from "./EvaluationConfirmDialog";

describe("EvaluationConfirmDialog", () => {
  it("展示标题与说明，并响应确认和取消操作", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    render(
      <EvaluationConfirmDialog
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

  it("空闲时按 Escape 取消，忙碌时禁止关闭和操作", () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const { rerender } = render(
      <EvaluationConfirmDialog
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
  });

  it("展示页面内错误并支持单独禁用确认操作", () => {
    render(
      <EvaluationConfirmDialog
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
});
