import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EvaluationDetail } from "../../api/evaluations";
import { ApiError } from "../../api/http";
import { EvaluationDetailPage } from "./EvaluationDetailPage";

const evaluationMocks = vi.hoisted(() => ({
  getEvaluationDetail: vi.fn<(courseId: string) => Promise<EvaluationDetail>>(),
}));
const authMocks = vi.hoisted(() => ({
  isAuthExpiredError: vi.fn<(error: unknown) => boolean>(),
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

function EvaluationListRouteProbe() {
  return <div>评教课程列表页</div>;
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
        <Route path="/evaluations" element={<EvaluationListRouteProbe />} />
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
    authMocks.isAuthExpiredError.mockImplementation(
      (error) => error instanceof ApiError && error.status === 401,
    );
    evaluationMocks.getEvaluationDetail.mockResolvedValue(DETAIL);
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
  });

  it("按后端顺序展示详情、预选和当前总分，并提供返回列表入口", async () => {
    renderDetail();

    expect(
      await screen.findByRole("heading", { level: 1, name: "课程 A" }),
    ).toBeInTheDocument();
    expect(screen.getByText("授课教师：教师 A")).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "当前总分" }),
    ).toHaveTextContent(/当前总分\s*18\s*分/);
    expect(screen.getByRole("link", { name: "返回课程列表" })).toHaveAttribute(
      "href",
      "/evaluations",
    );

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
      screen.getByRole("region", { name: "当前总分" }),
    ).toHaveTextContent(/当前总分\s*20\s*分/);
    expect(evaluationMocks.getEvaluationDetail).toHaveBeenCalledTimes(1);

    await user.click(secondOptions[1]);

    expect(secondOptions[1]).toBeChecked();
    expect(firstOptions[0]).toBeChecked();
    expect(
      screen.getByRole("region", { name: "当前总分" }),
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
      screen.getByRole("region", { name: "当前总分" }),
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
      screen.getByRole("region", { name: "当前总分" }),
    ).toHaveTextContent(/当前总分\s*8\.5\s*分/);

    const options = screen.getAllByRole("radio");
    await user.click(options[1]);
    expect(
      screen.getByRole("region", { name: "当前总分" }),
    ).toHaveTextContent(/当前总分\s*8\.25\s*分/);

    await user.click(options[2]);
    expect(
      screen.getByRole("region", { name: "当前总分" }),
    ).toHaveTextContent(/当前总分\s*8\.33\s*分/);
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
      screen.getByRole("region", { name: "当前总分" }),
    ).toHaveTextContent(/当前总分\s*10\s*分/);
    expect(screen.queryByText(/999/)).not.toBeInTheDocument();
  });

  it("详情失败显示错误和重试，请求进行中重复点击只重试一次", async () => {
    const user = userEvent.setup();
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

    await user.click(screen.getByRole("link", { name: "返回课程列表" }));
    expect(await screen.findByText("评教课程列表页")).toBeInTheDocument();
  });

  it("详情返回 401 时清除 token 并携带过期提示回登录页", async () => {
    evaluationMocks.getEvaluationDetail.mockRejectedValue(
      new ApiError("登录已过期，请重新登录", 401),
    );

    renderDetail();

    expect(await screen.findByText("登录页")).toBeInTheDocument();
    expect(screen.getByTestId("login-notice")).toHaveTextContent(
      "session-expired",
    );
    expect(sessionStorage.getItem("qfnu_auth_token")).toBeNull();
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
