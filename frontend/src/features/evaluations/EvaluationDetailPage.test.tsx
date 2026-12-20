import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  EvaluationDetail,
  EvaluationPresetResponse,
  EvaluationSubmitResponse,
  EvaluationSummary,
} from "../../api/evaluations";
import { isDemoMode, setDemoMode } from "../../api/authToken";
import { ApiError } from "../../api/http";
import { EvaluationListPage } from "./EvaluationListPage";
import { EvaluationDetailPage } from "./EvaluationDetailPage";

const evaluationMocks = vi.hoisted(() => ({
  getEvaluationDetail: vi.fn<(courseId: string) => Promise<EvaluationDetail>>(),
  applyEvaluationPreset: vi.fn<
    (courseId: string, targetScore: number) => Promise<EvaluationPresetResponse>
  >(),
  submitEvaluation: vi.fn<
    (
      courseId: string,
      selections: Record<string, string>,
    ) => Promise<EvaluationSubmitResponse>
  >(),
  listEvaluations: vi.fn<() => Promise<EvaluationSummary[]>>(),
}));
const authMocks = vi.hoisted(() => ({
  isAuthExpiredError: vi.fn<(error: unknown) => boolean>(),
  logout: vi.fn<() => Promise<void>>(),
}));

vi.mock("../../api/evaluations", () => evaluationMocks);
vi.mock("../../api/auth", () => authMocks);

const DETAIL: EvaluationDetail = {
  id: "course-1",
  course_name: "课程 A",
  teacher_name: "教师 A",
  indicators: [
    {
      id: "i1",
      title: "师德师风",
      options: [
        { option_id: "i1-a", label: "优", score: 10 },
        { option_id: "i1-b", label: "良", score: 8 },
      ],
    },
    {
      id: "i2",
      title: "教学准备",
      options: [
        { option_id: "i2-a", label: "优", score: 10 },
        { option_id: "i2-b", label: "中", score: 7 },
      ],
    },
  ],
  selections: { i1: "i1-b", i2: "i2-a" },
  total_score: 18,
};

function LoginRouteProbe() {
  const location = useLocation();
  const state = location.state as { notice?: string } | null;

  return (
    <>
      <div>登录页</div>
      <div data-testid="login-notice">{state?.notice ?? ""}</div>
    </>
  );
}

function renderDetail(courseId = "course-1", token = "token-1") {
  if (token !== "") {
    sessionStorage.setItem("qfnu_auth_token", token);
  }

  return render(
    <MemoryRouter
      initialEntries={[`/evaluations/${encodeURIComponent(courseId)}`]}
    >
      <Routes>
        <Route
          path="/evaluations/:courseId"
          element={<EvaluationDetailPage />}
        />
        <Route path="/evaluations" element={<EvaluationListPage />} />
        <Route path="/login" element={<LoginRouteProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("EvaluationDetailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    window.history.replaceState(null, "", "/");
    vi.spyOn(window.history, "back").mockImplementation(() => undefined);
    authMocks.isAuthExpiredError.mockImplementation(
      (error) => error instanceof ApiError && error.status === 401,
    );
    evaluationMocks.getEvaluationDetail.mockResolvedValue(DETAIL);
    evaluationMocks.applyEvaluationPreset.mockResolvedValue({
      selections: { i1: "i1-a", i2: "i2-b" },
      total_score: 17,
    });
    evaluationMocks.submitEvaluation.mockResolvedValue({
      ok: true,
      message: "保存成功",
    });
    evaluationMocks.listEvaluations.mockResolvedValue([]);
    authMocks.logout.mockResolvedValue(undefined);
  });

  it("没有认证密钥时直接回到登录页且不请求详情", async () => {
    renderDetail("course-1", "");

    expect(await screen.findByText("登录页")).toBeInTheDocument();
    expect(evaluationMocks.getEvaluationDetail).not.toHaveBeenCalled();
  });

  it("请求完成前显示加载状态并只请求一次详情", async () => {
    let resolveDetail: (detail: EvaluationDetail) => void = () => undefined;
    evaluationMocks.getEvaluationDetail.mockReturnValue(
      new Promise<EvaluationDetail>((resolve) => {
        resolveDetail = resolve;
      }),
    );

    const view = renderDetail();

    expect(screen.getByRole("status")).toHaveTextContent("正在加载评教详情...");
    expect(screen.getByRole("main")).toHaveAttribute("aria-busy", "true");
    expect(
      screen.queryByRole("region", { name: "当前总分与提交操作" }),
    ).not.toBeInTheDocument();
    expect(evaluationMocks.getEvaluationDetail).toHaveBeenCalledWith("course-1");

    view.rerender(
      <MemoryRouter initialEntries={["/evaluations/course-1"]}>
        <Routes>
          <Route
            path="/evaluations/:courseId"
            element={<EvaluationDetailPage />}
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(evaluationMocks.getEvaluationDetail).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveDetail(DETAIL);
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "课程 A" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toBeInTheDocument();
  });

  it("按后端顺序展示详情、预选和底部总分，且不渲染返回入口", async () => {
    renderDetail();

    expect(
      await screen.findByRole("heading", { level: 1, name: "课程 A" }),
    ).toBeInTheDocument();
    expect(screen.getByText("授课教师：教师 A")).toBeInTheDocument();
    const bottomBar = screen.getByRole("region", {
      name: "当前总分与提交操作",
    });
    expect(bottomBar).toHaveTextContent(/当前总分\s*18\s*分/);
    expect(
      within(bottomBar).getByRole("button", { name: "提交评教" }),
    ).toBeEnabled();
    expect(screen.getAllByText("当前总分")).toHaveLength(1);
    expect(screen.queryByText("返回课程列表")).not.toBeInTheDocument();

    const groups = screen.getAllByRole("group");
    expect(groups).toHaveLength(2);
    expect(groups[0]).toHaveAccessibleName("1. 师德师风");
    expect(groups[1]).toHaveAccessibleName("2. 教学准备");

    const firstOptions = within(groups[0]).getAllByRole("radio");
    expect(firstOptions).toHaveLength(2);
    expect(firstOptions[0]).toBeEnabled();
    expect(firstOptions[0]).not.toBeChecked();
    expect(firstOptions[1]).toBeChecked();
    expect(within(groups[0]).getByText("良")).toBeInTheDocument();
    expect(within(groups[0]).getByText("8 分")).toBeInTheDocument();

    const secondOptions = within(groups[1]).getAllByRole("radio");
    expect(secondOptions[0]).toBeChecked();
    expect(secondOptions[1]).not.toBeChecked();
    expect(
      [...firstOptions, ...secondOptions].every(
        (option) => !(option as HTMLInputElement).disabled,
      ),
    ).toBe(true);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.getItem("qfnu_auth_token")).toBe("token-1");
  });

  it("仅当前标签页为演示会话时显示演示模式标识", async () => {
    const realView = renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    expect(screen.queryByText("演示模式")).not.toBeInTheDocument();
    realView.unmount();

    sessionStorage.clear();
    setDemoMode(true);
    renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    expect(screen.getByText("演示模式")).toBeInTheDocument();
  });

  it("切换选项时更新互斥选择和总分，且不发送网络请求或写入存储", async () => {
    const user = userEvent.setup();
    renderDetail();

    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    const groups = screen.getAllByRole("group");
    const firstOptions = within(groups[0]).getAllByRole("radio");
    const secondOptions = within(groups[1]).getAllByRole("radio");

    await user.click(firstOptions[0]);

    expect(firstOptions[0]).toBeChecked();
    expect(firstOptions[1]).not.toBeChecked();
    expect(secondOptions[0]).toBeChecked();
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*20\s*分/);
    expect(evaluationMocks.getEvaluationDetail).toHaveBeenCalledTimes(1);

    await user.click(secondOptions[1]);

    expect(secondOptions[1]).toBeChecked();
    expect(firstOptions[0]).toBeChecked();
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*17\s*分/);
    expect(evaluationMocks.getEvaluationDetail).toHaveBeenCalledTimes(1);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.getItem("qfnu_auth_token")).toBe("token-1");
  });

  it("支持键盘切换选项并同步更新总分", async () => {
    const user = userEvent.setup();
    renderDetail();

    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    const firstOptions = within(screen.getAllByRole("group")[0]).getAllByRole(
      "radio",
    );

    firstOptions[0].focus();
    expect(firstOptions[0]).toHaveFocus();
    await user.keyboard(" ");

    expect(firstOptions[0]).toBeChecked();
    expect(firstOptions[1]).not.toBeChecked();
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*20\s*分/);
  });

  it("总分为小数时最多显示两位并去掉无意义的末尾零", async () => {
    const user = userEvent.setup();
    evaluationMocks.getEvaluationDetail.mockResolvedValue({
      ...DETAIL,
      indicators: [
        {
          id: "i1",
          title: "分数格式",
          options: [
            { option_id: "a", label: "甲", score: 8.5 },
            { option_id: "b", label: "乙", score: 8.25 },
            { option_id: "c", label: "丙", score: 8.333 },
          ],
        },
      ],
      selections: { i1: "a" },
      total_score: 8.5,
    });

    renderDetail();

    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*8\.5\s*分/);

    const options = screen.getAllByRole("radio");
    await user.click(options[1]);
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*8\.25\s*分/);

    await user.click(options[2]);
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*8\.33\s*分/);
  });

  it("展示全部预设并把对应目标分数发送到后端", async () => {
    const user = userEvent.setup();
    evaluationMocks.applyEvaluationPreset.mockImplementation(
      async (_courseId, targetScore) => ({
        selections: DETAIL.selections,
        total_score: targetScore,
      }),
    );

    renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });

    for (const target of [100, 98, 90, 89, 80, 70, 60, 50, 40]) {
      expect(
        screen.getByRole("button", { name: `${target} 分` }),
      ).toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: "30 分" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "20 分" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "10 分" })).not.toBeInTheDocument();

    for (const target of [98, 90, 89, 80, 70, 60, 50, 40]) {
      await user.click(screen.getByRole("button", { name: `${target} 分` }));
      await waitFor(() => {
        expect(evaluationMocks.applyEvaluationPreset).toHaveBeenLastCalledWith(
          "course-1",
          target,
        );
      });
      expect(
        await screen.findByText(`已应用 ${target} 分预设`),
      ).toBeInTheDocument();
    }
  });

  it("取消 100 分确认后不请求、不改变状态，且其他预设仍可继续使用", async () => {
    const user = userEvent.setup();

    renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    const groups = screen.getAllByRole("group");
    const beforeSelections = [
      ...within(groups[0]).getAllByRole("radio"),
      ...within(groups[1]).getAllByRole("radio"),
    ].map((option) => (option as HTMLInputElement).checked);

    await user.click(screen.getByRole("button", { name: "100 分" }));

    const dialog = await screen.findByRole("dialog", {
      name: "应用 100 分预设？",
    });
    expect(dialog).toHaveAccessibleDescription(
      "满分组合可能不符合教务系统的提交限制，后续提交可能失败。确定继续应用吗？",
    );
    await user.click(within(dialog).getByRole("button", { name: "取消" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(evaluationMocks.applyEvaluationPreset).not.toHaveBeenCalled();
    const afterSelections = [
      ...within(screen.getAllByRole("group")[0]).getAllByRole("radio"),
      ...within(screen.getAllByRole("group")[1]).getAllByRole("radio"),
    ].map((option) => (option as HTMLInputElement).checked);
    expect(afterSelections).toEqual(beforeSelections);
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*18\s*分/);
    expect(screen.getByRole("button", { name: "100 分" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "98 分" }));
    await waitFor(() => {
      expect(evaluationMocks.applyEvaluationPreset).toHaveBeenCalledWith(
        "course-1",
        98,
      );
    });
    expect(await screen.findByText("目标 98 分，实际 17 分")).toBeInTheDocument();
  });

  it("确认 100 分预设后发起请求并采用后端结果", async () => {
    const user = userEvent.setup();
    evaluationMocks.applyEvaluationPreset.mockResolvedValue({
      selections: { i1: "i1-a", i2: "i2-a" },
      total_score: 100,
    });

    renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    await user.click(screen.getByRole("button", { name: "100 分" }));
    const dialog = await screen.findByRole("dialog", {
      name: "应用 100 分预设？",
    });
    await user.click(within(dialog).getByRole("button", { name: "继续" }));

    await waitFor(() => {
      expect(evaluationMocks.applyEvaluationPreset).toHaveBeenCalledWith(
        "course-1",
        100,
      );
    });
    expect(await screen.findByText("已应用 100 分预设")).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*100\s*分/);
  });

  it("预设成功时整体替换选择，实际分数不同则同时展示目标与结果", async () => {
    const user = userEvent.setup();
    evaluationMocks.applyEvaluationPreset.mockResolvedValue({
      selections: { i1: "i1-a", i2: "i2-b" },
      total_score: 17,
    });

    renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    await user.click(screen.getByRole("button", { name: "98 分" }));

    expect(await screen.findByText("目标 98 分，实际 17 分")).toBeInTheDocument();
    const groups = screen.getAllByRole("group");
    expect(within(groups[0]).getAllByRole("radio")[0]).toBeChecked();
    expect(within(groups[1]).getAllByRole("radio")[1]).toBeChecked();
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*17\s*分/);

    await user.click(within(groups[0]).getAllByRole("radio")[1]);
    expect(screen.queryByText("目标 98 分，实际 17 分")).not.toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*15\s*分/);
  });

  it("预设请求进行中阻止重复预设和选项变更并显示进度", async () => {
    const user = userEvent.setup();
    let resolvePreset: (preset: EvaluationPresetResponse) => void = () =>
      undefined;
    evaluationMocks.applyEvaluationPreset.mockReturnValue(
      new Promise<EvaluationPresetResponse>((resolve) => {
        resolvePreset = resolve;
      }),
    );

    renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    const presetButton = screen.getByRole("button", { name: "98 分" });
    await user.click(presetButton);

    expect(
      await screen.findByText("正在应用 98 分预设..."),
    ).toBeInTheDocument();
    expect(
      screen
        .getAllByRole("button", { name: /\d+ 分/ })
        .every((button) => (button as HTMLButtonElement).disabled),
    ).toBe(true);
    expect(
      screen.getAllByRole("radio").every((radio) => (radio as HTMLInputElement).disabled),
    ).toBe(true);
    expect(screen.getByRole("button", { name: "提交评教" })).toBeDisabled();
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*18\s*分/);

    fireEvent.click(presetButton);
    fireEvent.click(screen.getAllByRole("radio")[0]);
    expect(evaluationMocks.applyEvaluationPreset).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolvePreset({
        selections: { i1: "i1-a", i2: "i2-b" },
        total_score: 98,
      });
    });
    expect(await screen.findByText("已应用 98 分预设")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "98 分" })).toBeEnabled();
    expect(
      screen.getAllByRole("radio").every((radio) => !(radio as HTMLInputElement).disabled),
    ).toBe(true);
    expect(screen.getByRole("button", { name: "提交评教" })).toBeEnabled();
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*98\s*分/);
  });

  it("预设失败保留详情、选择和总分，重试后恢复", async () => {
    const user = userEvent.setup();
    evaluationMocks.applyEvaluationPreset
      .mockRejectedValueOnce(
        new ApiError("教务系统暂时不可用，请稍后重试", 503),
      )
      .mockResolvedValueOnce({
        selections: { i1: "i1-a", i2: "i2-b" },
        total_score: 98,
      });

    renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    await user.click(screen.getByRole("button", { name: "98 分" }));

    expect(
      await screen.findByText("教务系统暂时不可用，请稍后重试"),
    ).toBeInTheDocument();
    const groups = screen.getAllByRole("group");
    expect(within(groups[0]).getAllByRole("radio")[1]).toBeChecked();
    expect(within(groups[1]).getAllByRole("radio")[0]).toBeChecked();
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*18\s*分/);
    expect(sessionStorage.getItem("qfnu_auth_token")).toBe("token-1");
    expect(screen.getByRole("button", { name: "98 分" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "98 分" }));
    expect(await screen.findByText("已应用 98 分预设")).toBeInTheDocument();
    expect(evaluationMocks.applyEvaluationPreset).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*98\s*分/);
  });

  it("预设返回 401 时清除 token 并携带过期提示回登录页", async () => {
    const user = userEvent.setup();
    evaluationMocks.applyEvaluationPreset.mockRejectedValue(
      new ApiError("登录已过期，请重新登录", 401),
    );

    renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    await user.click(screen.getByRole("button", { name: "80 分" }));

    expect(await screen.findByText("登录页")).toBeInTheDocument();
    expect(screen.getByTestId("login-notice")).toHaveTextContent(
      "session-expired",
    );
    expect(sessionStorage.getItem("qfnu_auth_token")).toBeNull();
  });

  it("页面卸载后忽略迟到的预设响应", async () => {
    const user = userEvent.setup();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let resolvePreset: (preset: EvaluationPresetResponse) => void = () =>
      undefined;
    evaluationMocks.applyEvaluationPreset.mockReturnValue(
      new Promise<EvaluationPresetResponse>((resolve) => {
        resolvePreset = resolve;
      }),
    );

    const view = renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    await user.click(screen.getByRole("button", { name: "98 分" }));
    await waitFor(() => {
      expect(evaluationMocks.applyEvaluationPreset).toHaveBeenCalledTimes(1);
    });

    view.unmount();
    await act(async () => {
      resolvePreset({
        selections: { i1: "i1-a", i2: "i2-b" },
        total_score: 98,
      });
    });

    expect(consoleError).not.toHaveBeenCalled();
  });

  it("打开完整提交摘要，取消和 Escape 均不发请求且保持当前状态", async () => {
    const user = userEvent.setup();
    renderDetail();

    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    await user.click(screen.getByRole("button", { name: "提交评教" }));

    const dialog = await screen.findByRole("dialog", { name: "确认提交" });
    expect(within(dialog).getByText("课程 A")).toBeInTheDocument();
    expect(within(dialog).getByText("教师 A")).toBeInTheDocument();
    expect(within(dialog).getByText("18 分")).toBeInTheDocument();

    const summaryList = within(dialog).getByRole("list", {
      name: "提交评价摘要",
    });
    const summaryItems = within(summaryList).getAllByRole("listitem");
    expect(summaryItems).toHaveLength(2);
    expect(summaryItems[0]).toHaveTextContent("1. 师德师风");
    expect(summaryItems[0]).toHaveTextContent("良");
    expect(summaryItems[0]).toHaveTextContent("8 分");
    expect(summaryItems[1]).toHaveTextContent("2. 教学准备");
    expect(summaryItems[1]).toHaveTextContent("优");
    expect(summaryItems[1]).toHaveTextContent("10 分");

    expect(within(dialog).getByRole("button", { name: "确认提交" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "提交评教" })).toBeDisabled();
    expect(screen.queryByRole("link", { name: "返回课程列表" })).not.toBeInTheDocument();
    expect(screen.queryByText("返回课程列表")).not.toBeInTheDocument();
    expect(
      screen
        .getAllByRole("radio")
        .every((radio) => (radio as HTMLInputElement).disabled),
    ).toBe(true);
    expect(
      screen
        .getAllByRole("button", { name: /\d+ 分/ })
        .every((button) => (button as HTMLButtonElement).disabled),
    ).toBe(true);

    await user.click(within(dialog).getByRole("button", { name: "取消" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(evaluationMocks.submitEvaluation).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "提交评教" })).toBeEnabled();
    expect(screen.queryByText("返回课程列表")).not.toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*18\s*分/);
    expect(within(screen.getAllByRole("group")[0]).getAllByRole("radio")[1]).toBeChecked();
    expect(localStorage.length).toBe(0);

    await user.click(screen.getByRole("button", { name: "提交评教" }));
    await screen.findByRole("dialog", { name: "确认提交" });
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*18\s*分/);
  });

  it("确认提交发送当前选择，成功后返回列表并重新加载最新状态", async () => {
    const user = userEvent.setup();
    evaluationMocks.listEvaluations.mockResolvedValue([
      {
        id: "0",
        course_name: "课程 A",
        teacher_name: "教师 A",
        status: "已提交",
      },
    ]);

    renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    await user.click(
      within(screen.getAllByRole("group")[0]).getAllByRole("radio")[0],
    );
    await user.click(screen.getByRole("button", { name: "提交评教" }));

    const dialog = await screen.findByRole("dialog", { name: "确认提交" });
    await user.click(
      within(dialog).getByRole("button", { name: "确认提交" }),
    );

    await waitFor(() => {
      expect(evaluationMocks.submitEvaluation).toHaveBeenCalledWith(
        "course-1",
        { i1: "i1-a", i2: "i2-a" },
      );
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "评教课程" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("已提交")).toBeInTheDocument();
    expect(evaluationMocks.listEvaluations).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/提交成功/)).not.toBeInTheDocument();
    expect(localStorage.length).toBe(0);
  });

  it("提交期间显示进度并阻止重复提交和所有后台操作", async () => {
    let resolveSubmit: (value: EvaluationSubmitResponse) => void = () =>
      undefined;
    evaluationMocks.submitEvaluation.mockReturnValue(
      new Promise<EvaluationSubmitResponse>((resolve) => {
        resolveSubmit = resolve;
      }),
    );

    renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    await userEvent.setup().click(
      screen.getByRole("button", { name: "提交评教" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "确认提交" });
    const confirmButton = within(dialog).getByRole("button", {
      name: "确认提交",
    });

    fireEvent.click(confirmButton);
    fireEvent.click(confirmButton);

    expect(
      await screen.findByText("正在提交评教..."),
    ).toBeInTheDocument();
    expect(evaluationMocks.submitEvaluation).toHaveBeenCalledTimes(1);
    expect(
      within(dialog).getByRole("button", { name: "确认提交" }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole("button", { name: "取消" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "提交评教" })).toBeDisabled();
    expect(
      screen
        .getAllByRole("button", { name: /\d+ 分/ })
        .every((button) => (button as HTMLButtonElement).disabled),
    ).toBe(true);
    expect(
      screen
        .getAllByRole("radio")
        .every((radio) => (radio as HTMLInputElement).disabled),
    ).toBe(true);
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveAttribute("aria-busy", "true");

    await act(async () => {
      resolveSubmit({ ok: true, message: "保存成功" });
    });
    expect(await screen.findByText("暂无评教课程")).toBeInTheDocument();
    expect(evaluationMocks.submitEvaluation).toHaveBeenCalledTimes(1);
  });

  it("提交返回 ok: false 时保留摘要和状态，并可显式重试成功", async () => {
    const user = userEvent.setup();
    evaluationMocks.submitEvaluation
      .mockResolvedValueOnce({
        ok: false,
        message: "当前课程不允许提交",
      })
      .mockResolvedValueOnce({
        ok: true,
        message: "保存成功",
      });
    evaluationMocks.listEvaluations.mockResolvedValue([
      {
        id: "0",
        course_name: "课程 A",
        teacher_name: "教师 A",
        status: "已提交",
      },
    ]);

    renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    await user.click(screen.getByRole("button", { name: "提交评教" }));
    const dialog = await screen.findByRole("dialog", { name: "确认提交" });
    await user.click(
      within(dialog).getByRole("button", { name: "确认提交" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "当前课程不允许提交",
    );
    expect(screen.getByRole("dialog", { name: "确认提交" })).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*18\s*分/);
    expect(
      within(screen.getAllByRole("group")[0]).getAllByRole("radio")[1],
    ).toBeChecked();
    expect(evaluationMocks.submitEvaluation).toHaveBeenCalledTimes(1);

    const retryButton = within(dialog).getByRole("button", {
      name: "重试提交",
    });
    expect(retryButton).toBeEnabled();
    await user.click(retryButton);

    await waitFor(() => {
      expect(evaluationMocks.submitEvaluation).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByText("已提交")).toBeInTheDocument();
    expect(evaluationMocks.listEvaluations).toHaveBeenCalledTimes(1);
  });

  it("提交发生 HTTP 错误时保留详情与选择，取消后不发第二次请求", async () => {
    const user = userEvent.setup();
    evaluationMocks.submitEvaluation.mockRejectedValue(
      new ApiError("教务系统暂时不可用，请稍后重试", 503),
    );

    renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    await user.click(screen.getByRole("button", { name: "提交评教" }));
    const dialog = await screen.findByRole("dialog", { name: "确认提交" });
    await user.click(
      within(dialog).getByRole("button", { name: "确认提交" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "教务系统暂时不可用，请稍后重试",
    );
    expect(sessionStorage.getItem("qfnu_auth_token")).toBe("token-1");
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*18\s*分/);
    expect(
      within(screen.getAllByRole("group")[0]).getAllByRole("radio")[1],
    ).toBeChecked();
    expect(evaluationMocks.submitEvaluation).toHaveBeenCalledTimes(1);

    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(evaluationMocks.submitEvaluation).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*18\s*分/);
  });

  it("提交返回 401 时清除 token 和演示标志并携带过期提示回登录页", async () => {
    const user = userEvent.setup();
    evaluationMocks.submitEvaluation.mockRejectedValue(
      new ApiError("登录已过期，请重新登录", 401),
    );

    renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    setDemoMode(true);
    await user.click(screen.getByRole("button", { name: "提交评教" }));
    const dialog = await screen.findByRole("dialog", { name: "确认提交" });
    await user.click(
      within(dialog).getByRole("button", { name: "确认提交" }),
    );

    expect(await screen.findByText("登录页")).toBeInTheDocument();
    expect(screen.getByTestId("login-notice")).toHaveTextContent(
      "session-expired",
    );
    expect(sessionStorage.getItem("qfnu_auth_token")).toBeNull();
    expect(isDemoMode()).toBe(false);
  });

  it("页面卸载后忽略迟到的提交响应", async () => {
    const user = userEvent.setup();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    let resolveSubmit: (value: EvaluationSubmitResponse) => void = () =>
      undefined;
    evaluationMocks.submitEvaluation.mockReturnValue(
      new Promise<EvaluationSubmitResponse>((resolve) => {
        resolveSubmit = resolve;
      }),
    );

    const view = renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    await user.click(screen.getByRole("button", { name: "提交评教" }));
    const dialog = await screen.findByRole("dialog", { name: "确认提交" });
    await user.click(
      within(dialog).getByRole("button", { name: "确认提交" }),
    );
    await waitFor(() => {
      expect(evaluationMocks.submitEvaluation).toHaveBeenCalledTimes(1);
    });

    view.unmount();
    await act(async () => {
      resolveSubmit({ ok: true, message: "保存成功" });
    });

    expect(evaluationMocks.listEvaluations).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("存在未选择指标时阻止打开提交摘要", async () => {
    const user = userEvent.setup();
    evaluationMocks.getEvaluationDetail.mockResolvedValue({
      ...DETAIL,
      selections: { i1: "i1-a", i2: "invalid" },
      total_score: 10,
    });

    renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    await user.click(screen.getByRole("button", { name: "提交评教" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "请先完成全部评价指标",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*10\s*分/);
  });

  it("系统返回优先关闭 100 分和提交摘要抽屉并停留详情页", async () => {
    const user = userEvent.setup();
    renderDetail();
    await screen.findByRole("heading", { level: 1, name: "课程 A" });

    await user.click(screen.getByRole("button", { name: "100 分" }));
    await screen.findByRole("dialog", { name: "应用 100 分预设？" });
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(
      screen.getByRole("heading", { level: 1, name: "课程 A" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "提交评教" }));
    await screen.findByRole("dialog", { name: "确认提交" });
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(
      screen.getByRole("heading", { level: 1, name: "课程 A" }),
    ).toBeInTheDocument();
  });

  it("无效或缺失选择显示为未选，并只累计有效选择", async () => {
    evaluationMocks.getEvaluationDetail.mockResolvedValue({
      ...DETAIL,
      indicators: [
        ...DETAIL.indicators,
        {
          id: "i3",
          title: "教学效果",
          options: [{ option_id: "i3-a", label: "优", score: 5 }],
        },
      ],
      selections: { i1: "i1-a", i2: "invalid", i3: "missing" },
      total_score: 999,
    });

    renderDetail();

    await screen.findByRole("heading", { level: 1, name: "课程 A" });
    const groups = screen.getAllByRole("group");
    expect(within(groups[0]).getAllByRole("radio")[0]).toBeChecked();
    expect(
      within(groups[1])
        .getAllByRole("radio")
        .some((option) => (option as HTMLInputElement).checked),
    ).toBe(false);
    expect(
      within(groups[2])
        .getAllByRole("radio")
        .some((option) => (option as HTMLInputElement).checked),
    ).toBe(false);
    expect(
      screen.getByRole("region", { name: "当前总分与提交操作" }),
    ).toHaveTextContent(/当前总分\s*10\s*分/);
    expect(screen.queryByText(/999/)).not.toBeInTheDocument();
  });

  it("详情失败显示错误和重试，请求进行中重复点击只重试一次", async () => {
    let resolveRetry: (detail: EvaluationDetail) => void = () => undefined;
    evaluationMocks.getEvaluationDetail
      .mockRejectedValueOnce(new ApiError("请求失败（502）", 502))
      .mockReturnValueOnce(
        new Promise<EvaluationDetail>((resolve) => {
          resolveRetry = resolve;
        }),
      );

    renderDetail();

    expect(await screen.findByRole("alert")).toHaveTextContent("请求失败（502）");
    expect(
      screen.queryByRole("region", { name: "当前总分与提交操作" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "课程 A" })).not.toBeInTheDocument();
    expect(sessionStorage.getItem("qfnu_auth_token")).toBe("token-1");

    const retryButton = screen.getByRole("button", { name: "重试" });
    fireEvent.click(retryButton);
    fireEvent.click(retryButton);
    expect(evaluationMocks.getEvaluationDetail).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent("正在加载评教详情...");

    await act(async () => {
      resolveRetry(DETAIL);
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "课程 A" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText("返回课程列表")).not.toBeInTheDocument();
  });

  it("详情返回 401 时清除 token 并携带过期提示回登录页", async () => {
    setDemoMode(true);
    evaluationMocks.getEvaluationDetail.mockRejectedValue(
      new ApiError("登录已过期，请重新登录", 401),
    );

    renderDetail();

    expect(await screen.findByText("登录页")).toBeInTheDocument();
    expect(screen.getByTestId("login-notice")).toHaveTextContent(
      "session-expired",
    );
    expect(sessionStorage.getItem("qfnu_auth_token")).toBeNull();
    expect(isDemoMode()).toBe(false);
  });

  it("详情返回 404 时作为普通错误处理并保留 token", async () => {
    evaluationMocks.getEvaluationDetail.mockRejectedValue(
      new ApiError("课程不存在", 404),
    );

    renderDetail();

    expect(await screen.findByRole("alert")).toHaveTextContent("课程不存在");
    expect(screen.queryByText("登录页")).not.toBeInTheDocument();
    expect(sessionStorage.getItem("qfnu_auth_token")).toBe("token-1");
  });
});
