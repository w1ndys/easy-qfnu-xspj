import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useParams,
} from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EvaluationSummary } from "../../api/evaluations";
import { isDemoMode, setDemoMode } from "../../api/authToken";
import { ApiError } from "../../api/http";
import { EvaluationListPage } from "./EvaluationListPage";

const pullMocks = vi.hoisted(() => ({
  onRefresh: null as null | (() => Promise<void>),
  disabled: false,
  renderText: null as
    | null
    | ((
        status: "pulling" | "canRelease" | "refreshing" | "complete",
      ) => string),
}));

vi.mock("antd-mobile", async (importOriginal) => {
  const actual = await importOriginal<typeof import("antd-mobile")>();
  return {
    ...actual,
    PullToRefresh: (props: {
      children?: ReactNode;
      onRefresh?: () => Promise<unknown>;
      disabled?: boolean;
      renderText?: (
        status: "pulling" | "canRelease" | "refreshing" | "complete",
      ) => ReactNode;
    }) => {
      pullMocks.onRefresh = props.onRefresh
        ? async () => {
            await props.onRefresh?.();
          }
        : null;
      pullMocks.disabled = Boolean(props.disabled);
      pullMocks.renderText = props.renderText
        ? (status) => String(props.renderText?.(status) ?? "")
        : null;
      return props.children;
    },
  };
});

const evaluationMocks = vi.hoisted(() => ({
  listEvaluations: vi.fn<() => Promise<EvaluationSummary[]>>(),
}));
const authMocks = vi.hoisted(() => ({
  isAuthExpiredError: vi.fn<(error: unknown) => boolean>(),
  logout: vi.fn<() => Promise<void>>(),
}));

vi.mock("../../api/evaluations", () => evaluationMocks);
vi.mock("../../api/auth", () => authMocks);

function LoginRouteProbe() {
  const location = useLocation();
  const state = location.state as { notice?: string } | null;

  return (
    <>
      <div>登录页</div>
      <div data-testid="login-location">
        {location.pathname}
        {location.search}
      </div>
      <div data-testid="login-notice">{state?.notice ?? ""}</div>
    </>
  );
}

function EvaluationDetailRouteProbe() {
  const { courseId } = useParams();

  return <div>详情路由：{courseId}</div>;
}

function renderEvaluationList() {
  return render(
    <MemoryRouter initialEntries={["/evaluations"]}>
      <Routes>
        <Route path="/evaluations" element={<EvaluationListPage />} />
        <Route
          path="/evaluations/:courseId"
          element={<EvaluationDetailRouteProbe />}
        />
        <Route path="/login" element={<LoginRouteProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

function loginWithToken(token = "token-1") {
  sessionStorage.setItem("qfnu_auth_token", token);
}

describe("EvaluationListPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    authMocks.isAuthExpiredError.mockImplementation(
      (error) => error instanceof ApiError && error.status === 401,
    );
    authMocks.logout.mockResolvedValue(undefined);
  });

  it("没有认证密钥时直接回到登录页且不请求课程列表", async () => {
    renderEvaluationList();

    expect(await screen.findByText("登录页")).toBeInTheDocument();
    expect(evaluationMocks.listEvaluations).not.toHaveBeenCalled();
  });

  it("按后端顺序展示课程，并为空或缺失状态显示未评", async () => {
    loginWithToken();
    evaluationMocks.listEvaluations.mockResolvedValue([
      {
        id: "0",
        course_name: "课程 A",
        teacher_name: "教师 A",
        status: null,
      },
      {
        id: "1",
        course_name: "课程 B",
        teacher_name: "教师 B",
        status: "",
      },
      {
        id: "2",
        course_name: "课程 C",
        teacher_name: "教师 C",
        status: "已评",
        evaluated_score: 96.5,
      },
      {
        id: "3",
        course_name: "课程 D",
        teacher_name: "教师 D",
        status: "已提交",
      },
      {
        id: "4",
        course_name: "课程 E",
        teacher_name: "教师 E",
        status: "待审核",
      },
    ]);

    renderEvaluationList();

    const list = await screen.findByRole("list", { name: "评教课程列表" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(5);
    expect(within(items[0]).getByText("课程 A")).toBeInTheDocument();
    expect(within(items[0]).getByText("未评")).toBeInTheDocument();
    expect(within(items[1]).getByText("未评")).toBeInTheDocument();
    expect(within(items[2]).getByText("已评")).toBeInTheDocument();
    expect(within(items[2]).getByText("96.5 分")).toBeInTheDocument();
    expect(within(items[3]).getByText("已提交")).toBeInTheDocument();
    expect(within(items[4]).getByText("待审核")).toBeInTheDocument();
    expect(within(list).queryAllByRole("button")).toHaveLength(0);
    const links = within(list).getAllByRole("link");
    expect(links).toHaveLength(5);
    expect(links[0]).toHaveAttribute("href", "/evaluations/0");
    expect(links[0]).toHaveAccessibleName(/课程 A.*教师 A.*未评/);
    expect(links[2]).toHaveAccessibleName(/课程 C.*教师 C.*96\.5 分.*已评/);
    expect(links[3]).toHaveAccessibleName(/课程 D.*教师 D.*已提交/);
    expect(evaluationMocks.listEvaluations).toHaveBeenCalledWith();
    expect(sessionStorage.getItem("qfnu_auth_token")).toBe("token-1");
    expect(localStorage.length).toBe(0);
  });

  it("激活课程条目后进入对应详情路由", async () => {
    const user = userEvent.setup();
    loginWithToken();
    evaluationMocks.listEvaluations.mockResolvedValue([
      {
        id: "课程/1",
        course_name: "课程 A",
        teacher_name: "教师 A",
        status: "未评",
      },
    ]);

    renderEvaluationList();
    await user.click(await screen.findByRole("link", { name: /课程 A/ }));

    expect(await screen.findByText("详情路由：课程/1")).toBeInTheDocument();
    expect(evaluationMocks.listEvaluations).toHaveBeenCalledTimes(1);
  });

  it("空课程数组显示空状态并保留可用的刷新操作", async () => {
    loginWithToken();
    evaluationMocks.listEvaluations.mockResolvedValue([]);

    renderEvaluationList();

    expect(await screen.findByText("暂无评教课程")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "刷新课程列表" })).toBeEnabled();
  });

  it("移动端顶部只保留品牌、退出、评教课程标题和显式刷新", async () => {
    const user = userEvent.setup();
    loginWithToken();
    evaluationMocks.listEvaluations.mockResolvedValue([]);

    renderEvaluationList();

    expect(
      await screen.findByRole("heading", { level: 1, name: "评教课程" }),
    ).toBeInTheDocument();
    expect(screen.getByText("曲奇评教助手")).toBeInTheDocument();
    expect(screen.queryByText("课程列表")).not.toBeInTheDocument();
    expect(screen.queryByText("返回课程列表")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "退出登录" }),
    ).toBeInTheDocument();
    const refreshButton = screen.getByRole("button", { name: "刷新课程列表" });
    expect(refreshButton).toBeInTheDocument();

    await user.tab();
    expect(screen.getByRole("button", { name: "退出登录" })).toHaveFocus();
    await user.tab();
    expect(refreshButton).toHaveFocus();
  });

  it("仅当前标签页为演示会话时显示演示模式标识", async () => {
    loginWithToken();
    evaluationMocks.listEvaluations.mockResolvedValue([]);

    const realView = renderEvaluationList();
    await screen.findByText("暂无评教课程");
    expect(screen.queryByText("演示模式")).not.toBeInTheDocument();
    realView.unmount();

    sessionStorage.clear();
    loginWithToken();
    setDemoMode(true);
    renderEvaluationList();
    await screen.findByText("暂无评教课程");
    expect(screen.getByText("演示模式")).toBeInTheDocument();
  });

  it("请求完成前显示加载状态并禁用刷新", async () => {
    loginWithToken();
    let resolveCourses: (courses: EvaluationSummary[]) => void = () => undefined;
    evaluationMocks.listEvaluations.mockReturnValue(
      new Promise<EvaluationSummary[]>((resolve) => {
        resolveCourses = resolve;
      }),
    );

    renderEvaluationList();

    expect(screen.getByRole("status")).toHaveTextContent("正在加载课程...");
    expect(
      screen.getByRole("button", { name: "正在加载课程列表" }),
    ).toBeDisabled();
    expect(screen.getByRole("main")).toHaveAttribute("aria-busy", "true");

    await act(async () => {
      resolveCourses([]);
    });
    expect(await screen.findByText("暂无评教课程")).toBeInTheDocument();
  });

  it("刷新成功后整体替换课程并支持空结果", async () => {
    const user = userEvent.setup();
    loginWithToken();
    evaluationMocks.listEvaluations
      .mockResolvedValueOnce([
        {
          id: "0",
          course_name: "旧课程",
          teacher_name: "旧教师",
          status: "未评",
        },
      ])
      .mockResolvedValueOnce([]);

    renderEvaluationList();
    await screen.findByText("旧课程");
    await user.click(screen.getByRole("button", { name: "刷新课程列表" }));

    expect(await screen.findByText("暂无评教课程")).toBeInTheDocument();
    expect(screen.queryByText("旧课程")).not.toBeInTheDocument();
    expect(evaluationMocks.listEvaluations).toHaveBeenCalledTimes(2);
  });

  it("下拉刷新成功后整体替换课程", async () => {
    loginWithToken();
    evaluationMocks.listEvaluations
      .mockResolvedValueOnce([
        {
          id: "0",
          course_name: "旧课程",
          teacher_name: "旧教师",
          status: "未评",
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "1",
          course_name: "下拉刷新后的课程",
          teacher_name: "新教师",
          status: "已提交",
        },
      ]);

    renderEvaluationList();
    await screen.findByText("旧课程");
    expect(pullMocks.onRefresh).not.toBeNull();
    expect(pullMocks.disabled).toBe(false);

    await act(async () => {
      await pullMocks.onRefresh?.();
    });

    expect(
      await screen.findByText("下拉刷新后的课程"),
    ).toBeInTheDocument();
    expect(evaluationMocks.listEvaluations).toHaveBeenCalledTimes(2);
    expect(pullMocks.renderText?.("complete")).toBe("刷新完成");
  });

  it("下拉刷新失败保留旧列表并显示页面错误与失败文案", async () => {
    loginWithToken();
    evaluationMocks.listEvaluations
      .mockResolvedValueOnce([
        {
          id: "0",
          course_name: "已有课程",
          teacher_name: "已有教师",
          status: "未评",
        },
      ])
      .mockRejectedValueOnce(
        new ApiError("教务系统暂时不可用，请稍后重试", 503),
      );

    renderEvaluationList();
    await screen.findByText("已有课程");
    await act(async () => {
      await pullMocks.onRefresh?.();
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "教务系统暂时不可用，请稍后重试",
    );
    expect(screen.getByText("已有课程")).toBeInTheDocument();
    expect(pullMocks.renderText?.("complete")).toBe(
      "刷新失败，请查看页面提示",
    );
    expect(pullMocks.disabled).toBe(false);
  });

  it("下拉刷新进行中禁用显式刷新，并阻止重复下拉产生第二个请求", async () => {
    loginWithToken();
    let resolveRefresh: (courses: EvaluationSummary[]) => void = () =>
      undefined;
    evaluationMocks.listEvaluations
      .mockResolvedValueOnce([
        {
          id: "0",
          course_name: "已有课程",
          teacher_name: "已有教师",
          status: "未评",
        },
      ])
      .mockReturnValueOnce(
        new Promise<EvaluationSummary[]>((resolve) => {
          resolveRefresh = resolve;
        }),
      );

    renderEvaluationList();
    await screen.findByText("已有课程");
    let firstRefresh: Promise<void> = Promise.resolve();
    act(() => {
      firstRefresh = pullMocks.onRefresh?.() ?? Promise.resolve();
    });

    await waitFor(() => {
      expect(evaluationMocks.listEvaluations).toHaveBeenCalledTimes(2);
    });
    expect(pullMocks.disabled).toBe(true);
    expect(
      screen.getByRole("button", { name: "正在刷新课程列表" }),
    ).toBeDisabled();

    await act(async () => {
      await pullMocks.onRefresh?.();
    });
    expect(evaluationMocks.listEvaluations).toHaveBeenCalledTimes(2);

    await act(async () => {
      resolveRefresh([
        {
          id: "1",
          course_name: "刷新后的课程",
          teacher_name: "刷新后的教师",
          status: "已评",
        },
      ]);
      await firstRefresh;
    });
    expect(await screen.findByText("刷新后的课程")).toBeInTheDocument();
  });

  it("下拉刷新返回空数组时进入空状态", async () => {
    loginWithToken();
    evaluationMocks.listEvaluations
      .mockResolvedValueOnce([
        {
          id: "0",
          course_name: "已有课程",
          teacher_name: "已有教师",
          status: "未评",
        },
      ])
      .mockResolvedValueOnce([]);

    renderEvaluationList();
    await screen.findByText("已有课程");
    await act(async () => {
      await pullMocks.onRefresh?.();
    });

    expect(await screen.findByText("暂无评教课程")).toBeInTheDocument();
    expect(screen.queryByText("已有课程")).not.toBeInTheDocument();
  });

  it("下拉刷新返回 401 时清理认证并回登录页显示过期提示", async () => {
    loginWithToken();
    setDemoMode(true);
    evaluationMocks.listEvaluations
      .mockResolvedValueOnce([
        {
          id: "0",
          course_name: "已有课程",
          teacher_name: "已有教师",
          status: "未评",
        },
      ])
      .mockRejectedValueOnce(new ApiError("登录已过期，请重新登录", 401));

    renderEvaluationList();
    await screen.findByText("已有课程");
    await act(async () => {
      await pullMocks.onRefresh?.();
    });

    expect(await screen.findByText("登录页")).toBeInTheDocument();
    expect(screen.getByTestId("login-notice")).toHaveTextContent(
      "session-expired",
    );
    expect(sessionStorage.getItem("qfnu_auth_token")).toBeNull();
    expect(isDemoMode()).toBe(false);
  });

  it("初始失败显示错误和重试，重试后恢复课程", async () => {
    const user = userEvent.setup();
    loginWithToken();
    evaluationMocks.listEvaluations
      .mockRejectedValueOnce(new ApiError("请求失败（502）", 502))
      .mockResolvedValueOnce([
        {
          id: "0",
          course_name: "课程 A",
          teacher_name: "教师 A",
          status: "已评",
        },
      ]);

    renderEvaluationList();

    expect(await screen.findByRole("alert")).toHaveTextContent("请求失败（502）");
    expect(screen.queryByText("暂无评教课程")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));

    expect(await screen.findByText("课程 A")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(evaluationMocks.listEvaluations).toHaveBeenCalledTimes(2);
  });

  it("刷新失败时保留已有列表和 token，重试后恢复", async () => {
    const user = userEvent.setup();
    loginWithToken();
    evaluationMocks.listEvaluations
      .mockResolvedValueOnce([
        {
          id: "0",
          course_name: "已有课程",
          teacher_name: "已有教师",
          status: "未评",
        },
      ])
      .mockRejectedValueOnce(
        new ApiError("网络连接失败，请检查网络后重试", null),
      )
      .mockResolvedValueOnce([
        {
          id: "1",
          course_name: "恢复后的课程",
          teacher_name: "恢复后的教师",
          status: "已评",
        },
      ]);

    renderEvaluationList();
    await screen.findByText("已有课程");
    await user.click(screen.getByRole("button", { name: "刷新课程列表" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "网络连接失败，请检查网络后重试",
    );
    expect(screen.getByText("已有课程")).toBeInTheDocument();
    expect(sessionStorage.getItem("qfnu_auth_token")).toBe("token-1");

    await user.click(screen.getByRole("button", { name: "重试" }));

    expect(await screen.findByText("恢复后的课程")).toBeInTheDocument();
    expect(screen.queryByText("已有课程")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("刷新请求进行中重复触发只发送一个请求并保留旧列表", async () => {
    loginWithToken();
    let resolveRefresh: (courses: EvaluationSummary[]) => void = () => undefined;
    evaluationMocks.listEvaluations
      .mockResolvedValueOnce([
        {
          id: "0",
          course_name: "已有课程",
          teacher_name: "已有教师",
          status: "未评",
        },
      ])
      .mockReturnValueOnce(
        new Promise<EvaluationSummary[]>((resolve) => {
          resolveRefresh = resolve;
        }),
      );

    renderEvaluationList();
    await screen.findByText("已有课程");
    const refreshButton = screen.getByRole("button", { name: "刷新课程列表" });

    await act(async () => {
      fireEvent.click(refreshButton);
      fireEvent.click(refreshButton);
    });

    expect(evaluationMocks.listEvaluations).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole("button", { name: "正在刷新课程列表" }),
    ).toBeDisabled();
    expect(screen.getByText("已有课程")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("正在刷新课程列表");

    await act(async () => {
      resolveRefresh([
        {
          id: "1",
          course_name: "刷新后的课程",
          teacher_name: "刷新后的教师",
          status: "已评",
        },
      ]);
    });
    expect(await screen.findByText("刷新后的课程")).toBeInTheDocument();
  });

  it("初始请求返回 401 时清除 token 并跳转登录页显示过期提示", async () => {
    loginWithToken();
    setDemoMode(true);
    evaluationMocks.listEvaluations.mockRejectedValue(
      new ApiError("登录已过期，请重新登录", 401),
    );

    renderEvaluationList();

    expect(await screen.findByText("登录页")).toBeInTheDocument();
    expect(screen.getByTestId("login-location")).toHaveTextContent(/^\/login$/);
    expect(screen.getByTestId("login-notice")).toHaveTextContent(
      "session-expired",
    );
    expect(sessionStorage.getItem("qfnu_auth_token")).toBeNull();
    expect(isDemoMode()).toBe(false);
    expect(localStorage.length).toBe(0);
  });

  it("初始请求返回 404 时按普通错误处理并保留 token", async () => {
    loginWithToken();
    evaluationMocks.listEvaluations.mockRejectedValue(
      new ApiError("课程资源不存在", 404),
    );

    renderEvaluationList();

    expect(await screen.findByRole("alert")).toHaveTextContent("课程资源不存在");
    expect(screen.queryByText("登录页")).not.toBeInTheDocument();
    expect(sessionStorage.getItem("qfnu_auth_token")).toBe("token-1");
  });

  it("刷新请求返回 401 时清除 token 并跳转登录页显示过期提示", async () => {
    const user = userEvent.setup();
    loginWithToken();
    evaluationMocks.listEvaluations
      .mockResolvedValueOnce([
        {
          id: "0",
          course_name: "课程 A",
          teacher_name: "教师 A",
          status: "未评",
        },
      ])
      .mockRejectedValueOnce(new ApiError("登录已过期，请重新登录", 401));

    renderEvaluationList();
    await screen.findByText("课程 A");
    await user.click(screen.getByRole("button", { name: "刷新课程列表" }));

    expect(await screen.findByText("登录页")).toBeInTheDocument();
    expect(screen.getByTestId("login-notice")).toHaveTextContent(
      "session-expired",
    );
    expect(sessionStorage.getItem("qfnu_auth_token")).toBeNull();
    expect(screen.queryByText("课程 A")).not.toBeInTheDocument();
  });

  it("点击退出登录会注销并清除 token，然后返回登录页", async () => {
    const user = userEvent.setup();
    loginWithToken();
    setDemoMode(true);
    evaluationMocks.listEvaluations.mockResolvedValue([]);

    renderEvaluationList();
    await screen.findByText("暂无评教课程");
    await user.click(screen.getByRole("button", { name: "退出登录" }));

    expect(authMocks.logout).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("登录页")).toBeInTheDocument();
    expect(screen.getByTestId("login-notice")).toHaveTextContent("");
    expect(sessionStorage.getItem("qfnu_auth_token")).toBeNull();
    expect(isDemoMode()).toBe(false);
  });

  it("退出请求失败时仍清除 token 并返回登录页", async () => {
    const user = userEvent.setup();
    loginWithToken();
    evaluationMocks.listEvaluations.mockResolvedValue([]);
    authMocks.logout.mockRejectedValue(new Error("network"));

    renderEvaluationList();
    await screen.findByText("暂无评教课程");
    await user.click(screen.getByRole("button", { name: "退出登录" }));

    expect(await screen.findByText("登录页")).toBeInTheDocument();
    expect(sessionStorage.getItem("qfnu_auth_token")).toBeNull();
  });
});
