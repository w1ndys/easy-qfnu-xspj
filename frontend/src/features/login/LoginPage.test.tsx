import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/http";
import { AppRoutes } from "../../app/router";
import { LoginPage } from "./LoginPage";

const sessionMocks = vi.hoisted(() => ({
  clearSessionId: vi.fn<() => void>(),
  createSession: vi.fn<() => Promise<string>>(),
  fetchCaptcha: vi.fn<(sessionId: string) => Promise<string>>(),
  getSessionId: vi.fn<() => string>(),
  isSessionExpiredError: vi.fn<(error: unknown) => boolean>(),
  login: vi.fn<
    (
      sessionId: string,
      payload: { account: string; password: string; captcha: string },
    ) => Promise<{ ok: boolean; message: string }>
  >(),
}));

vi.mock("../../api/sessions", () => sessionMocks);

const CAPTCHA_IMAGE = "data:image/jpeg;base64,captcha-image";
const NEXT_CAPTCHA_IMAGE = "data:image/jpeg;base64,next-captcha-image";

function renderLoginPage() {
  return render(
    <MemoryRouter initialEntries={["/login"]}>
      <LoginPage />
    </MemoryRouter>,
  );
}

function renderLoginFlow() {
  return render(
    <MemoryRouter initialEntries={["/login"]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe("LoginPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionMocks.isSessionExpiredError.mockImplementation(
      (error) =>
        error instanceof ApiError && (error.status === 401 || error.status === 404),
    );
  });

  it("没有会话时创建会话并显示验证码", async () => {
    sessionMocks.getSessionId.mockReturnValue("");
    sessionMocks.createSession.mockResolvedValue("session-new");
    sessionMocks.fetchCaptcha.mockResolvedValue(CAPTCHA_IMAGE);

    renderLoginPage();

    const captchaImage = await screen.findByAltText("登录验证码");
    expect(captchaImage).toHaveAttribute("src", CAPTCHA_IMAGE);
    expect(sessionMocks.createSession).toHaveBeenCalledTimes(1);
    expect(sessionMocks.fetchCaptcha).toHaveBeenCalledWith("session-new");
  });

  it("已有会话时复用会话并只获取验证码", async () => {
    sessionMocks.getSessionId.mockReturnValue("session-existing");
    sessionMocks.fetchCaptcha.mockResolvedValue(CAPTCHA_IMAGE);

    renderLoginPage();

    await screen.findByAltText("登录验证码");
    expect(sessionMocks.createSession).not.toHaveBeenCalled();
    expect(sessionMocks.fetchCaptcha).toHaveBeenCalledWith("session-existing");
  });

  it("已有会话失效时清除标识并自动创建一次新会话", async () => {
    sessionMocks.getSessionId.mockReturnValue("session-stale");
    sessionMocks.fetchCaptcha
      .mockRejectedValueOnce(new ApiError("会话不存在或已过期", 404))
      .mockResolvedValueOnce(CAPTCHA_IMAGE);
    sessionMocks.createSession.mockResolvedValue("session-fresh");

    renderLoginPage();

    await screen.findByAltText("登录验证码");
    expect(sessionMocks.clearSessionId).toHaveBeenCalledTimes(1);
    expect(sessionMocks.createSession).toHaveBeenCalledTimes(1);
    expect(sessionMocks.fetchCaptcha.mock.calls).toEqual([
      ["session-stale"],
      ["session-fresh"],
    ]);
  });

  it("新会话仍然失效时停止恢复并显示可重试错误", async () => {
    sessionMocks.getSessionId.mockReturnValue("session-stale");
    sessionMocks.fetchCaptcha.mockRejectedValue(
      new ApiError("会话不存在或已过期", 404),
    );
    sessionMocks.createSession.mockResolvedValue("session-fresh");

    renderLoginPage();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("登录环境初始化失败，请稍后重试");
    expect(screen.getByRole("button", { name: "重试加载" })).toBeInTheDocument();
    expect(sessionMocks.createSession).toHaveBeenCalledTimes(1);
    expect(sessionMocks.fetchCaptcha).toHaveBeenCalledTimes(2);
  });

  it("加载失败后点击重试可以恢复验证码", async () => {
    const user = userEvent.setup();
    sessionMocks.getSessionId
      .mockReturnValueOnce("")
      .mockReturnValue("session-new");
    sessionMocks.createSession.mockResolvedValue("session-new");
    sessionMocks.fetchCaptcha
      .mockRejectedValueOnce(new ApiError("网络连接失败，请检查网络后重试", null))
      .mockResolvedValueOnce(CAPTCHA_IMAGE);

    renderLoginPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "网络连接失败，请检查网络后重试",
    );
    await user.click(screen.getByRole("button", { name: "重试加载" }));

    expect(await screen.findByAltText("登录验证码")).toHaveAttribute(
      "src",
      CAPTCHA_IMAGE,
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(sessionMocks.createSession).toHaveBeenCalledTimes(1);
    expect(sessionMocks.fetchCaptcha).toHaveBeenCalledTimes(2);
  });

  it("刷新验证码时保留账号密码并清空验证码", async () => {
    const user = userEvent.setup();
    sessionMocks.getSessionId.mockReturnValue("session-existing");
    sessionMocks.fetchCaptcha
      .mockResolvedValueOnce(CAPTCHA_IMAGE)
      .mockResolvedValueOnce(NEXT_CAPTCHA_IMAGE);

    renderLoginPage();
    await screen.findByAltText("登录验证码");

    expect(
      screen.getByRole("heading", { level: 1, name: "曲奇评教助手" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("本服务由微信公众号【曲奇味卷卷】提供技术支持"),
    ).toBeInTheDocument();
    expect(screen.queryByText("登录教务账号")).not.toBeInTheDocument();
    expect(
      screen.queryByText("输入教务账号、密码和验证码，开始课程评价"),
    ).not.toBeInTheDocument();

    const accountInput = screen.getByLabelText("教务账号");
    const passwordInput = screen.getByLabelText("密码");
    const captchaInput = screen.getByLabelText("验证码");
    await user.type(accountInput, "test-account");
    await user.type(passwordInput, "test-password");
    await user.type(captchaInput, "ABCD");

    await user.click(screen.getByRole("button", { name: "刷新验证码" }));

    await waitFor(() => {
      expect(screen.getByAltText("登录验证码")).toHaveAttribute(
        "src",
        NEXT_CAPTCHA_IMAGE,
      );
    });
    expect(accountInput).toHaveValue("test-account");
    expect(passwordInput).toHaveValue("test-password");
    expect(captchaInput).toHaveValue("");
    expect(sessionMocks.createSession).not.toHaveBeenCalled();
    expect(sessionMocks.fetchCaptcha.mock.calls).toEqual([
      ["session-existing"],
      ["session-existing"],
    ]);
  });

  it("重新创建会话时保留账号密码并清空验证码", async () => {
    const user = userEvent.setup();
    sessionMocks.getSessionId.mockReturnValue("session-existing");
    sessionMocks.fetchCaptcha
      .mockResolvedValueOnce(CAPTCHA_IMAGE)
      .mockResolvedValueOnce(NEXT_CAPTCHA_IMAGE);
    sessionMocks.createSession.mockResolvedValue("session-recreated");

    renderLoginPage();
    await screen.findByAltText("登录验证码");

    const accountInput = screen.getByLabelText("教务账号");
    const passwordInput = screen.getByLabelText("密码");
    const captchaInput = screen.getByLabelText("验证码");
    await user.type(accountInput, "test-account");
    await user.type(passwordInput, "test-password");
    await user.type(captchaInput, "ABCD");

    await user.click(screen.getByRole("button", { name: "重新创建会话" }));

    await waitFor(() => {
      expect(screen.getByAltText("登录验证码")).toHaveAttribute(
        "src",
        NEXT_CAPTCHA_IMAGE,
      );
    });
    expect(accountInput).toHaveValue("test-account");
    expect(passwordInput).toHaveValue("test-password");
    expect(captchaInput).toHaveValue("");
    expect(sessionMocks.clearSessionId).toHaveBeenCalledTimes(1);
    expect(sessionMocks.createSession).toHaveBeenCalledTimes(1);
    expect(sessionMocks.fetchCaptcha.mock.calls).toEqual([
      ["session-existing"],
      ["session-recreated"],
    ]);
  });

  it("刷新验证码时会话失效则自动恢复一次", async () => {
    const user = userEvent.setup();
    sessionMocks.getSessionId.mockReturnValue("session-stale");
    sessionMocks.fetchCaptcha
      .mockResolvedValueOnce(CAPTCHA_IMAGE)
      .mockRejectedValueOnce(new ApiError("会话不存在或已过期", 404))
      .mockResolvedValueOnce(NEXT_CAPTCHA_IMAGE);
    sessionMocks.createSession.mockResolvedValue("session-recovered");

    renderLoginPage();
    await screen.findByAltText("登录验证码");

    await user.type(screen.getByLabelText("教务账号"), "test-account");
    await user.type(screen.getByLabelText("密码"), "test-password");
    await user.type(screen.getByLabelText("验证码"), "ABCD");
    await user.click(screen.getByRole("button", { name: "刷新验证码" }));

    await waitFor(() => {
      expect(screen.getByAltText("登录验证码")).toHaveAttribute(
        "src",
        NEXT_CAPTCHA_IMAGE,
      );
    });
    expect(screen.getByLabelText("教务账号")).toHaveValue("test-account");
    expect(screen.getByLabelText("密码")).toHaveValue("test-password");
    expect(screen.getByLabelText("验证码")).toHaveValue("");
    expect(sessionMocks.clearSessionId).toHaveBeenCalledTimes(1);
    expect(sessionMocks.createSession).toHaveBeenCalledTimes(1);
    expect(sessionMocks.fetchCaptcha.mock.calls).toEqual([
      ["session-stale"],
      ["session-stale"],
      ["session-recovered"],
    ]);
  });

  it("刷新失败时清空验证码、保留账号密码并允许重试", async () => {
    const user = userEvent.setup();
    sessionMocks.getSessionId.mockReturnValue("session-existing");
    sessionMocks.fetchCaptcha
      .mockResolvedValueOnce(CAPTCHA_IMAGE)
      .mockRejectedValueOnce(new ApiError("网络连接失败，请检查网络后重试", null))
      .mockResolvedValueOnce(NEXT_CAPTCHA_IMAGE);

    renderLoginPage();
    await screen.findByAltText("登录验证码");

    const accountInput = screen.getByLabelText("教务账号");
    const passwordInput = screen.getByLabelText("密码");
    const captchaInput = screen.getByLabelText("验证码");
    await user.type(accountInput, "test-account");
    await user.type(passwordInput, "test-password");
    await user.type(captchaInput, "ABCD");
    await user.click(screen.getByRole("button", { name: "刷新验证码" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "网络连接失败，请检查网络后重试",
    );
    expect(screen.queryByAltText("登录验证码")).not.toBeInTheDocument();
    expect(accountInput).toHaveValue("test-account");
    expect(passwordInput).toHaveValue("test-password");
    expect(captchaInput).toHaveValue("");
    expect(
      screen.getByRole("button", { name: "重试加载验证码" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "重试加载" }));

    expect(await screen.findByAltText("登录验证码")).toHaveAttribute(
      "src",
      NEXT_CAPTCHA_IMAGE,
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(accountInput).toHaveValue("test-account");
    expect(passwordInput).toHaveValue("test-password");
  });

  it("展示全新表单、遮罩密码与正式版文案且不持久化输入", async () => {
    const user = userEvent.setup();
    sessionMocks.getSessionId.mockReturnValue("session-existing");
    sessionMocks.fetchCaptcha.mockResolvedValue(CAPTCHA_IMAGE);

    renderLoginPage();
    await screen.findByAltText("登录验证码");

    const accountInput = screen.getByLabelText("教务账号");
    const passwordInput = screen.getByLabelText("密码");
    const captchaInput = screen.getByLabelText("验证码");

    expect(passwordInput).toHaveAttribute("type", "password");
    await user.type(accountInput, "test-account");
    await user.type(passwordInput, "test-password");
    await user.type(captchaInput, "ABCD");

    expect(accountInput).toHaveValue("test-account");
    expect(passwordInput).toHaveValue("test-password");
    expect(captchaInput).toHaveValue("ABCD");
    expect(localStorage.length).toBe(0);
    expect(screen.getByText(/最终结果以教务系统为准/)).toBeInTheDocument();
    expect(screen.queryByText("换一张")).not.toBeInTheDocument();
    expect(screen.queryByText(/临时版本|页面不美观|会自动休眠/)).not.toBeInTheDocument();
  });

  it("必填项缺失时显示具体错误并聚焦首个缺失字段", async () => {
    const user = userEvent.setup();
    sessionMocks.getSessionId.mockReturnValue("session-existing");
    sessionMocks.fetchCaptcha.mockResolvedValue(CAPTCHA_IMAGE);

    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    await user.click(screen.getByRole("button", { name: "登录并获取课程" }));

    expect(screen.getByText("请输入教务账号")).toBeInTheDocument();
    expect(screen.getByText("请输入密码")).toBeInTheDocument();
    expect(screen.getByText("请输入验证码")).toBeInTheDocument();
    expect(sessionMocks.login).not.toHaveBeenCalled();
    expect(screen.getByLabelText("教务账号")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("教务账号")).toHaveAttribute(
      "aria-describedby",
      "login-account-error",
    );
    expect(screen.getByLabelText("密码")).toHaveAttribute(
      "aria-describedby",
      "login-password-error",
    );
    expect(screen.getByLabelText("验证码")).toHaveAttribute(
      "aria-describedby",
      "login-captcha-error",
    );
    await waitFor(() => {
      expect(screen.getByLabelText("教务账号")).toHaveFocus();
    });
  });

  it("登录成功后进入占位页且不展示虚构评教数据", async () => {
    const user = userEvent.setup();
    sessionMocks.getSessionId.mockReturnValue("session-existing");
    sessionMocks.fetchCaptcha.mockResolvedValue(CAPTCHA_IMAGE);
    sessionMocks.login.mockResolvedValue({ ok: true, message: "登录成功" });

    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    await user.type(screen.getByLabelText("教务账号"), "test-account");
    await user.type(screen.getByLabelText("密码"), "test-password");
    await user.type(screen.getByLabelText("验证码"), "ABCD");
    await user.click(screen.getByRole("button", { name: "登录并获取课程" }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "登录成功" }),
    ).toBeInTheDocument();
    expect(sessionMocks.login).toHaveBeenCalledWith("session-existing", {
      account: "test-account",
      password: "test-password",
      captcha: "ABCD",
    });
    expect(
      screen.getByText("课程列表将在下一阶段接入，本阶段用于验收登录和会话恢复流程。"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "返回登录" })).toBeInTheDocument();
    expect(screen.queryByText("授课教师")).not.toBeInTheDocument();
    expect(screen.queryByText("暂无评教课程")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "返回登录" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "曲奇评教助手" }),
    ).toBeInTheDocument();
  });

  it("登录响应未确认成功时停留在登录页并显示错误", async () => {
    const user = userEvent.setup();
    sessionMocks.getSessionId.mockReturnValue("session-existing");
    sessionMocks.fetchCaptcha.mockResolvedValue(CAPTCHA_IMAGE);
    sessionMocks.login.mockResolvedValue({ ok: false, message: "登录未完成" });

    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    await user.type(screen.getByLabelText("教务账号"), "test-account");
    await user.type(screen.getByLabelText("密码"), "test-password");
    await user.type(screen.getByLabelText("验证码"), "ABCD");
    await user.click(screen.getByRole("button", { name: "登录并获取课程" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("登录未完成");
    expect(screen.getByLabelText("教务账号")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 1, name: "登录成功" }),
    ).not.toBeInTheDocument();
  });

  it("后端拒绝登录时显示错误、刷新验证码并保留账号密码", async () => {
    const user = userEvent.setup();
    sessionMocks.getSessionId.mockReturnValue("session-existing");
    sessionMocks.fetchCaptcha
      .mockResolvedValueOnce(CAPTCHA_IMAGE)
      .mockResolvedValueOnce(NEXT_CAPTCHA_IMAGE);
    sessionMocks.login.mockRejectedValue(new ApiError("验证码错误，请刷新后重试", 400));

    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    const accountInput = screen.getByLabelText("教务账号");
    const passwordInput = screen.getByLabelText("密码");
    const captchaInput = screen.getByLabelText("验证码");
    await user.type(accountInput, "test-account");
    await user.type(passwordInput, "test-password");
    await user.type(captchaInput, "ABCD");
    await user.click(screen.getByRole("button", { name: "登录并获取课程" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "验证码错误，请刷新后重试",
    );
    await waitFor(() => {
      expect(screen.getByAltText("登录验证码")).toHaveAttribute(
        "src",
        NEXT_CAPTCHA_IMAGE,
      );
    });
    expect(accountInput).toHaveValue("test-account");
    expect(passwordInput).toHaveValue("test-password");
    expect(captchaInput).toHaveValue("");
    expect(sessionMocks.fetchCaptcha.mock.calls).toEqual([
      ["session-existing"],
      ["session-existing"],
    ]);
    expect(sessionMocks.createSession).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "登录并获取课程" }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("heading", { level: 1, name: "登录成功" }),
    ).not.toBeInTheDocument();
  });

  it("拒绝登录后刷新验证码失败时显示两个错误和重试入口", async () => {
    const user = userEvent.setup();
    sessionMocks.getSessionId.mockReturnValue("session-existing");
    sessionMocks.fetchCaptcha
      .mockResolvedValueOnce(CAPTCHA_IMAGE)
      .mockRejectedValueOnce(new ApiError("请求超时，请稍后重试", null));
    sessionMocks.login.mockRejectedValue(new ApiError("验证码错误，请刷新后重试", 400));

    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    const accountInput = screen.getByLabelText("教务账号");
    const passwordInput = screen.getByLabelText("密码");
    const captchaInput = screen.getByLabelText("验证码");
    await user.type(accountInput, "test-account");
    await user.type(passwordInput, "test-password");
    await user.type(captchaInput, "ABCD");
    await user.click(screen.getByRole("button", { name: "登录并获取课程" }));

    await waitFor(() => {
      expect(screen.getByText("验证码错误，请刷新后重试")).toBeInTheDocument();
      expect(screen.getByText("请求超时，请稍后重试")).toBeInTheDocument();
    });
    expect(accountInput).toHaveValue("test-account");
    expect(passwordInput).toHaveValue("test-password");
    expect(captchaInput).toHaveValue("");
    expect(screen.queryByAltText("登录验证码")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重试加载" })).toBeInTheDocument();
  });

  it("登录时会话失效则重建会话、刷新验证码并保留账号密码", async () => {
    const user = userEvent.setup();
    sessionMocks.getSessionId.mockReturnValue("session-stale");
    sessionMocks.fetchCaptcha
      .mockResolvedValueOnce(CAPTCHA_IMAGE)
      .mockResolvedValueOnce(NEXT_CAPTCHA_IMAGE);
    sessionMocks.createSession.mockResolvedValue("session-recovered");
    sessionMocks.login.mockRejectedValue(new ApiError("会话不存在或已过期", 404));

    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    const accountInput = screen.getByLabelText("教务账号");
    const passwordInput = screen.getByLabelText("密码");
    const captchaInput = screen.getByLabelText("验证码");
    await user.type(accountInput, "test-account");
    await user.type(passwordInput, "test-password");
    await user.type(captchaInput, "ABCD");
    await user.click(screen.getByRole("button", { name: "登录并获取课程" }));

    expect(
      await screen.findByText("登录会话已过期，已重新创建，请重新输入验证码"),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByAltText("登录验证码")).toHaveAttribute(
        "src",
        NEXT_CAPTCHA_IMAGE,
      );
    });
    expect(accountInput).toHaveValue("test-account");
    expect(passwordInput).toHaveValue("test-password");
    expect(captchaInput).toHaveValue("");
    expect(sessionMocks.clearSessionId).toHaveBeenCalledTimes(1);
    expect(sessionMocks.createSession).toHaveBeenCalledTimes(1);
    expect(sessionMocks.fetchCaptcha.mock.calls).toEqual([
      ["session-stale"],
      ["session-recovered"],
    ]);
    expect(sessionMocks.login).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole("heading", { level: 1, name: "登录成功" }),
    ).not.toBeInTheDocument();
  });

  it("登录网络失败时保留表单和验证码并允许重试", async () => {
    const user = userEvent.setup();
    sessionMocks.getSessionId.mockReturnValue("session-existing");
    sessionMocks.fetchCaptcha.mockResolvedValue(CAPTCHA_IMAGE);
    sessionMocks.login.mockRejectedValue(
      new ApiError("网络连接失败，请检查网络后重试", null),
    );

    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    const accountInput = screen.getByLabelText("教务账号");
    const passwordInput = screen.getByLabelText("密码");
    const captchaInput = screen.getByLabelText("验证码");
    await user.type(accountInput, "test-account");
    await user.type(passwordInput, "test-password");
    await user.type(captchaInput, "ABCD");
    await user.click(screen.getByRole("button", { name: "登录并获取课程" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "网络连接失败，请检查网络后重试",
    );
    expect(accountInput).toHaveValue("test-account");
    expect(passwordInput).toHaveValue("test-password");
    expect(captchaInput).toHaveValue("ABCD");
    expect(screen.getByAltText("登录验证码")).toHaveAttribute("src", CAPTCHA_IMAGE);
    expect(
      screen.queryByRole("heading", { level: 1, name: "登录成功" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "登录并获取课程" }),
    ).toBeEnabled();
  });

  it("登录服务异常时保留表单且不显示成功状态", async () => {
    const user = userEvent.setup();
    sessionMocks.getSessionId.mockReturnValue("session-existing");
    sessionMocks.fetchCaptcha.mockResolvedValue(CAPTCHA_IMAGE);
    sessionMocks.login.mockRejectedValue(new ApiError("请求失败（502）", 502));

    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    await user.type(screen.getByLabelText("教务账号"), "test-account");
    await user.type(screen.getByLabelText("密码"), "test-password");
    await user.type(screen.getByLabelText("验证码"), "ABCD");
    await user.click(screen.getByRole("button", { name: "登录并获取课程" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("请求失败（502）");
    expect(screen.getByLabelText("教务账号")).toHaveValue("test-account");
    expect(screen.getByLabelText("密码")).toHaveValue("test-password");
    expect(screen.getByLabelText("验证码")).toHaveValue("ABCD");
    expect(
      screen.queryByRole("heading", { level: 1, name: "登录成功" }),
    ).not.toBeInTheDocument();
  });

  it("登录提交期间显示加载状态并禁用重复操作", async () => {
    const user = userEvent.setup();
    sessionMocks.getSessionId.mockReturnValue("session-existing");
    sessionMocks.fetchCaptcha.mockResolvedValue(CAPTCHA_IMAGE);

    let resolveLogin: (result: { ok: boolean; message: string }) => void = () => undefined;
    sessionMocks.login.mockReturnValue(
      new Promise<{ ok: boolean; message: string }>((resolve) => {
        resolveLogin = resolve;
      }),
    );

    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    await user.type(screen.getByLabelText("教务账号"), "test-account");
    await user.type(screen.getByLabelText("密码"), "test-password");
    await user.type(screen.getByLabelText("验证码"), "ABCD");
    await user.click(screen.getByRole("button", { name: "登录并获取课程" }));

    expect(
      await screen.findByRole("button", { name: "登录中..." }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "刷新验证码" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "重新创建会话" })).toBeDisabled();

    await act(async () => {
      resolveLogin({ ok: true, message: "登录成功" });
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "登录成功" }),
    ).toBeInTheDocument();
  });

  it("登录流程不将账号、密码和验证码输出到控制台", async () => {
    const user = userEvent.setup();
    const consoleSpies = (
      ["log", "info", "warn", "error"] as const
    ).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
    sessionMocks.getSessionId.mockReturnValue("session-existing");
    sessionMocks.fetchCaptcha.mockResolvedValue(CAPTCHA_IMAGE);
    sessionMocks.login.mockResolvedValue({ ok: true, message: "登录成功" });

    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    await user.type(screen.getByLabelText("教务账号"), "private-account");
    await user.type(screen.getByLabelText("密码"), "private-password");
    await user.type(screen.getByLabelText("验证码"), "PRIVATE");
    await user.click(screen.getByRole("button", { name: "登录并获取课程" }));
    await screen.findByRole("heading", { level: 1, name: "登录成功" });

    const consoleOutput = consoleSpies
      .flatMap((spy) => spy.mock.calls.flat())
      .map((value) => String(value))
      .join(" ");
    expect(consoleOutput).not.toContain("private-account");
    expect(consoleOutput).not.toContain("private-password");
    expect(consoleOutput).not.toContain("PRIVATE");
    expect(localStorage.length).toBe(0);
  });

  it("无成功导航状态直接访问占位页时回到登录页", async () => {
    sessionMocks.getSessionId.mockReturnValue("session-existing");
    sessionMocks.fetchCaptcha.mockResolvedValue(CAPTCHA_IMAGE);

    render(
      <MemoryRouter initialEntries={["/evaluations"]}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole("heading", { level: 1, name: "曲奇评教助手" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 1, name: "登录成功" }),
    ).not.toBeInTheDocument();
  });
});
