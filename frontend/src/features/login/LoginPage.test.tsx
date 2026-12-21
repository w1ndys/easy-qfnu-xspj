import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/http";
import { LoginPage } from "./LoginPage";

const authMocks = vi.hoisted(() => ({
  fetchLoginCaptcha: vi.fn<(loginId: string) => Promise<string>>(),
  login: vi.fn<
    (payload: {
      login_id: string;
      account: string;
      password: string;
      captcha: string;
    }) => Promise<{ token: string; expires_at: string }>
  >(),
  startLoginSession: vi.fn<
    () => Promise<{ login_id: string; image_base64: string }>
  >(),
  startDemoLogin: vi.fn<
    () => Promise<{
      token: string;
      expires_at: string;
      is_demo?: boolean;
    }>
  >(),
}));

vi.mock("../../api/auth", () => authMocks);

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
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/evaluations" element={<div>评教课程入口</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

function renderLoginWithNotice() {
  return render(
    <MemoryRouter
      initialEntries={[
        { pathname: "/login", state: { notice: "session-expired" } },
      ]}
    >
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/evaluations" element={<div>评教课程入口</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

async function fillValidForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("教务账号"), "test-account");
  await user.type(screen.getByLabelText("密码"), "test-password");
  await user.type(screen.getByLabelText("验证码"), "ABCD");
}

describe("LoginPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMocks.startLoginSession.mockResolvedValue({
      login_id: "login-1",
      image_base64: CAPTCHA_IMAGE,
    });
    authMocks.startDemoLogin.mockResolvedValue({
      token: "demo-token",
      expires_at: "2026-12-20T10:00:00Z",
      is_demo: true,
    });
  });

  it("初始化创建待登录会话并显示验证码，不写入认证存储", async () => {
    renderLoginPage();

    expect(await screen.findByAltText("登录验证码")).toHaveAttribute(
      "src",
      CAPTCHA_IMAGE,
    );
    expect(authMocks.startLoginSession).toHaveBeenCalledTimes(1);
    expect(authMocks.fetchLoginCaptcha).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("账号和密码按 Enter 按顺序移动焦点且不提交登录", async () => {
    const user = userEvent.setup();
    renderLoginPage();
    await screen.findByAltText("登录验证码");

    const account = screen.getByLabelText("教务账号");
    const password = screen.getByLabelText("密码");
    const captcha = screen.getByLabelText("验证码");
    account.focus();

    await user.keyboard("{Enter}");
    expect(password).toHaveFocus();
    expect(authMocks.login).not.toHaveBeenCalled();

    await user.keyboard("{Enter}");
    expect(captcha).toHaveFocus();
    expect(authMocks.login).not.toHaveBeenCalled();
  });

  it("输入法组合期间的 Enter 不移动焦点", async () => {
    renderLoginPage();
    await screen.findByAltText("登录验证码");
    const account = screen.getByLabelText("教务账号");
    const password = screen.getByLabelText("密码");
    account.focus();

    fireEvent.keyDown(account, { key: "Enter", isComposing: true });

    expect(account).toHaveFocus();
    expect(password).not.toHaveFocus();
  });

  it("验证码加载中按 Enter 不提交登录", async () => {
    const user = userEvent.setup();
    let resolveSession: (value: {
      login_id: string;
      image_base64: string;
    }) => void = () => undefined;
    authMocks.startLoginSession.mockReturnValue(
      new Promise((resolve) => {
        resolveSession = resolve;
      }),
    );

    renderLoginFlow();
    const captcha = screen.getByLabelText("验证码");
    await user.type(captcha, "ABCD");
    await user.keyboard("{Enter}");

    expect(authMocks.login).not.toHaveBeenCalled();
    await act(async () => {
      resolveSession({
        login_id: "login-1",
        image_base64: CAPTCHA_IMAGE,
      });
    });
  });

  it("验证码就绪时按 Enter 只提交一次并进入课程列表", async () => {
    const user = userEvent.setup();
    authMocks.login.mockResolvedValue({
      token: "token-1",
      expires_at: "2026-12-20T10:00:00Z",
    });
    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    await fillValidForm(user);
    expect(screen.getByLabelText("验证码")).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(await screen.findByText("评教课程入口")).toBeInTheDocument();
    expect(authMocks.login).toHaveBeenCalledTimes(1);
  });

  it("刷新验证码使用当前 login_id 并保留账号密码", async () => {
    const user = userEvent.setup();
    authMocks.fetchLoginCaptcha.mockResolvedValue(NEXT_CAPTCHA_IMAGE);
    renderLoginPage();
    await screen.findByAltText("登录验证码");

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
    expect(authMocks.fetchLoginCaptcha).toHaveBeenCalledWith("login-1");
    expect(accountInput).toHaveValue("test-account");
    expect(passwordInput).toHaveValue("test-password");
    expect(captchaInput).toHaveValue("");
    expect(authMocks.startLoginSession).toHaveBeenCalledTimes(1);
  });

  it("重新开始登录会使用新的 login_id 并保留账号密码", async () => {
    const user = userEvent.setup();
    authMocks.startLoginSession
      .mockResolvedValueOnce({ login_id: "login-1", image_base64: CAPTCHA_IMAGE })
      .mockResolvedValueOnce({
        login_id: "login-2",
        image_base64: NEXT_CAPTCHA_IMAGE,
      });
    renderLoginPage();
    await screen.findByAltText("登录验证码");

    const accountInput = screen.getByLabelText("教务账号");
    const passwordInput = screen.getByLabelText("密码");
    const captchaInput = screen.getByLabelText("验证码");
    await user.type(accountInput, "test-account");
    await user.type(passwordInput, "test-password");
    await user.type(captchaInput, "ABCD");
    await user.click(screen.getByRole("button", { name: "重新开始登录" }));

    await waitFor(() => {
      expect(screen.getByAltText("登录验证码")).toHaveAttribute(
        "src",
        NEXT_CAPTCHA_IMAGE,
      );
    });
    expect(authMocks.startLoginSession).toHaveBeenCalledTimes(2);
    expect(accountInput).toHaveValue("test-account");
    expect(passwordInput).toHaveValue("test-password");
    expect(captchaInput).toHaveValue("");
  });

  it("刷新验证码时 login_id 失效会自动重建一次", async () => {
    const user = userEvent.setup();
    authMocks.startLoginSession
      .mockResolvedValueOnce({ login_id: "login-old", image_base64: CAPTCHA_IMAGE })
      .mockResolvedValueOnce({
        login_id: "login-new",
        image_base64: NEXT_CAPTCHA_IMAGE,
      });
    authMocks.fetchLoginCaptcha.mockRejectedValueOnce(
      new ApiError("登录会话不存在或已过期", 404),
    );
    renderLoginPage();
    await screen.findByAltText("登录验证码");

    await user.click(screen.getByRole("button", { name: "刷新验证码" }));

    await waitFor(() => {
      expect(screen.getByAltText("登录验证码")).toHaveAttribute(
        "src",
        NEXT_CAPTCHA_IMAGE,
      );
    });
    expect(authMocks.startLoginSession).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("刷新验证码失败后保留账号密码并可重试", async () => {
    const user = userEvent.setup();
    authMocks.startLoginSession
      .mockResolvedValueOnce({ login_id: "login-1", image_base64: CAPTCHA_IMAGE })
      .mockResolvedValueOnce({
        login_id: "login-2",
        image_base64: NEXT_CAPTCHA_IMAGE,
      });
    authMocks.fetchLoginCaptcha.mockRejectedValueOnce(
      new ApiError("网络连接失败，请检查网络后重试", null),
    );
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
    expect(accountInput).toHaveValue("test-account");
    expect(passwordInput).toHaveValue("test-password");
    expect(captchaInput).toHaveValue("");
    expect(screen.queryByAltText("登录验证码")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "重试加载" }));

    expect(await screen.findByAltText("登录验证码")).toHaveAttribute(
      "src",
      NEXT_CAPTCHA_IMAGE,
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("初始化失败显示错误并可重新创建待登录会话", async () => {
    const user = userEvent.setup();
    authMocks.startLoginSession.mockRejectedValueOnce(
      new ApiError("请求失败（503）", 503),
    );
    renderLoginPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "请求失败（503）",
    );
    await user.click(screen.getByRole("button", { name: "重试加载" }));

    expect(await screen.findByAltText("登录验证码")).toBeInTheDocument();
    expect(authMocks.startLoginSession).toHaveBeenCalledTimes(2);
  });

  it("展示全新表单、遮罩密码与正式版文案且不持久化输入", async () => {
    const user = userEvent.setup();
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
    expect(passwordInput).toHaveAttribute("type", "password");

    await user.type(accountInput, "test-account");
    await user.type(passwordInput, "test-password");
    await user.type(captchaInput, "ABCD");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(screen.getByText(/最终结果以教务系统为准/)).toBeInTheDocument();
    expect(screen.queryByText("换一张")).not.toBeInTheDocument();
    expect(
      screen.queryByText(/临时版本|页面不美观|会自动休眠/),
    ).not.toBeInTheDocument();
  });

  it("账号字段声明为普通文本用户名输入并保留密码字段语义", async () => {
    renderLoginPage();
    await screen.findByAltText("登录验证码");

    const accountInput = screen.getByLabelText("教务账号");
    const passwordInput = screen.getByLabelText("密码");

    expect(accountInput).toHaveAttribute("type", "text");
    expect(accountInput).toHaveAttribute("name", "username");
    expect(accountInput).toHaveAttribute("autocomplete", "username");
    expect(accountInput).toHaveAttribute("inputmode", "text");
    expect(accountInput).toHaveAttribute("autocapitalize", "none");
    expect(accountInput).toHaveAttribute("autocorrect", "off");
    expect(accountInput).not.toHaveAttribute("type", "password");
    expect(passwordInput).toHaveAttribute("type", "password");
    expect(passwordInput).toHaveAttribute("autocomplete", "current-password");
  });

  it("必填项缺失时显示具体错误并聚焦首个缺失字段", async () => {
    const user = userEvent.setup();
    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    await user.click(screen.getByRole("button", { name: "登录并获取课程" }));

    expect(screen.getByText("请输入教务账号")).toBeInTheDocument();
    expect(screen.getByText("请输入密码")).toBeInTheDocument();
    expect(screen.getByText("请输入验证码")).toBeInTheDocument();
    expect(authMocks.login).not.toHaveBeenCalled();
    expect(screen.getByLabelText("教务账号")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("教务账号")).toHaveAttribute(
      "aria-describedby",
      "login-account-error",
    );
    await waitFor(() => {
      expect(screen.getByLabelText("教务账号")).toHaveFocus();
    });
  });

  it("登录成功后携带 login_id 并进入评教课程入口", async () => {
    const user = userEvent.setup();
    authMocks.login.mockResolvedValue({
      token: "token-1",
      expires_at: "2026-12-20T10:00:00Z",
    });
    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "登录并获取课程" }));

    expect(await screen.findByText("评教课程入口")).toBeInTheDocument();
    expect(authMocks.login).toHaveBeenCalledWith({
      login_id: "login-1",
      account: "test-account",
      password: "test-password",
      captcha: "ABCD",
    });
  });

  it("登录 400 拒绝时刷新当前登录会话验证码并保留账号密码", async () => {
    const user = userEvent.setup();
    authMocks.login.mockRejectedValue(
      new ApiError("验证码错误，请刷新后重试", 400),
    );
    authMocks.fetchLoginCaptcha.mockResolvedValue(NEXT_CAPTCHA_IMAGE);
    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    const accountInput = screen.getByLabelText("教务账号");
    const passwordInput = screen.getByLabelText("密码");
    const captchaInput = screen.getByLabelText("验证码");
    await fillValidForm(user);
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
    expect(authMocks.fetchLoginCaptcha).toHaveBeenCalledWith("login-1");
    expect(authMocks.login).toHaveBeenCalledTimes(1);
  });

  it("登录 400 后刷新验证码失败时同时显示错误与重试入口", async () => {
    const user = userEvent.setup();
    authMocks.login.mockRejectedValue(
      new ApiError("验证码错误，请刷新后重试", 400),
    );
    authMocks.fetchLoginCaptcha.mockRejectedValue(
      new ApiError("请求超时，请稍后重试", null),
    );
    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "登录并获取课程" }));

    await waitFor(() => {
      expect(screen.getByText("验证码错误，请刷新后重试")).toBeInTheDocument();
      expect(screen.getByText("请求超时，请稍后重试")).toBeInTheDocument();
    });
    expect(screen.queryByAltText("登录验证码")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重试加载" })).toBeInTheDocument();
  });

  it("登录时 login_id 失效会重建待登录会话并保留账号密码", async () => {
    const user = userEvent.setup();
    authMocks.startLoginSession
      .mockResolvedValueOnce({ login_id: "login-old", image_base64: CAPTCHA_IMAGE })
      .mockResolvedValueOnce({
        login_id: "login-new",
        image_base64: NEXT_CAPTCHA_IMAGE,
      });
    authMocks.login.mockRejectedValue(
      new ApiError("登录会话不存在或已过期", 404),
    );
    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    const accountInput = screen.getByLabelText("教务账号");
    const passwordInput = screen.getByLabelText("密码");
    const captchaInput = screen.getByLabelText("验证码");
    await fillValidForm(user);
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
    expect(authMocks.startLoginSession).toHaveBeenCalledTimes(2);
    expect(authMocks.login).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["网络连接失败，请检查网络后重试", null],
    ["请求失败（503）", 503],
  ])(
    "登录请求失败（%s）时保留表单和验证码并允许重试",
    async (message, status) => {
      const user = userEvent.setup();
      authMocks.login.mockRejectedValue(new ApiError(message, status));
      renderLoginFlow();
      await screen.findByAltText("登录验证码");

      const accountInput = screen.getByLabelText("教务账号");
      const passwordInput = screen.getByLabelText("密码");
      const captchaInput = screen.getByLabelText("验证码");
      await fillValidForm(user);
      await user.click(screen.getByRole("button", { name: "登录并获取课程" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      expect(accountInput).toHaveValue("test-account");
      expect(passwordInput).toHaveValue("test-password");
      expect(captchaInput).toHaveValue("ABCD");
      expect(screen.getByAltText("登录验证码")).toHaveAttribute(
        "src",
        CAPTCHA_IMAGE,
      );
      expect(
        screen.getByRole("button", { name: "登录并获取课程" }),
      ).toBeEnabled();
    },
  );

  it("登录提交期间显示加载状态并禁用重复操作", async () => {
    const user = userEvent.setup();
    let resolveLogin: (value: { token: string; expires_at: string }) => void =
      () => undefined;
    authMocks.login.mockReturnValue(
      new Promise((resolve) => {
        resolveLogin = resolve;
      }),
    );
    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "登录并获取课程" }));

    expect(
      await screen.findByRole("button", { name: "登录中..." }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "刷新验证码" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "重新开始登录" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "使用演示账号" })).toBeDisabled();
    expect(screen.getByLabelText("教务账号")).toBeDisabled();
    expect(screen.getByLabelText("密码")).toBeDisabled();
    expect(screen.getByLabelText("验证码")).toBeDisabled();

    await act(async () => {
      resolveLogin({
        token: "token-1",
        expires_at: "2026-12-20T10:00:00Z",
      });
    });
    expect(await screen.findByText("评教课程入口")).toBeInTheDocument();
  });

  it("登录流程不将账号、密码和验证码输出到控制台", async () => {
    const user = userEvent.setup();
    const consoleSpies = (
      ["log", "info", "warn", "error"] as const
    ).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
    authMocks.login.mockResolvedValue({
      token: "token-1",
      expires_at: "2026-12-20T10:00:00Z",
    });
    renderLoginFlow();
    await screen.findByAltText("登录验证码");

    await user.type(screen.getByLabelText("教务账号"), "private-account");
    await user.type(screen.getByLabelText("密码"), "private-password");
    await user.type(screen.getByLabelText("验证码"), "PRIVATE");
    await user.click(screen.getByRole("button", { name: "登录并获取课程" }));
    await screen.findByText("评教课程入口");

    const consoleOutput = consoleSpies
      .flatMap((spy) => spy.mock.calls.flat())
      .map((value) => String(value))
      .join(" ");
    expect(consoleOutput).not.toContain("private-account");
    expect(consoleOutput).not.toContain("private-password");
    expect(consoleOutput).not.toContain("PRIVATE");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("真实验证码加载失败时仍可一键进入演示模式", async () => {
    const user = userEvent.setup();
    authMocks.startLoginSession.mockRejectedValue(
      new ApiError("教务系统暂时不可用，请稍后重试", 503),
    );

    renderLoginFlow();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "教务系统暂时不可用，请稍后重试",
    );
    const demoButton = screen.getByRole("button", { name: "使用演示账号" });
    expect(demoButton).toBeEnabled();

    await user.click(demoButton);

    await waitFor(() => {
      expect(authMocks.startDemoLogin).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText("评教课程入口")).toBeInTheDocument();
  });

  it("演示登录进行中阻止重复点击，成功后进入课程列表", async () => {
    const user = userEvent.setup();
    let resolveDemo: (value: {
      token: string;
      expires_at: string;
      is_demo: boolean;
    }) => void = () => undefined;
    authMocks.startDemoLogin.mockReturnValue(
      new Promise((resolve) => {
        resolveDemo = resolve;
      }),
    );

    renderLoginFlow();
    await screen.findByAltText("登录验证码");
    await user.click(screen.getByRole("button", { name: "使用演示账号" }));

    const busyButton = screen.getByRole("button", {
      name: "正在进入演示模式...",
    });
    expect(busyButton).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "登录并获取课程" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "刷新验证码" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "重新开始登录" })).toBeDisabled();
    expect(screen.getByLabelText("教务账号")).toBeDisabled();
    expect(screen.getByLabelText("密码")).toBeDisabled();
    expect(screen.getByLabelText("验证码")).toBeDisabled();
    expect(authMocks.startDemoLogin).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveDemo({
        token: "demo-token",
        expires_at: "2026-12-20T10:00:00Z",
        is_demo: true,
      });
    });
    expect(await screen.findByText("评教课程入口")).toBeInTheDocument();
    expect(authMocks.startDemoLogin).toHaveBeenCalledTimes(1);
  });

  it("演示登录失败时显示中文错误并保留已有输入", async () => {
    const user = userEvent.setup();
    authMocks.startDemoLogin.mockRejectedValue(
      new ApiError("演示服务暂时不可用，请稍后重试", 503),
    );

    renderLoginPage();
    await screen.findByAltText("登录验证码");
    const accountInput = screen.getByLabelText("教务账号");
    const passwordInput = screen.getByLabelText("密码");
    await user.type(accountInput, "test-account");
    await user.type(passwordInput, "test-password");
    await user.click(screen.getByRole("button", { name: "使用演示账号" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "演示服务暂时不可用，请稍后重试",
    );
    expect(accountInput).toHaveValue("test-account");
    expect(passwordInput).toHaveValue("test-password");
    expect(screen.getByRole("button", { name: "使用演示账号" })).toBeEnabled();
  });

  it("登录过期路由状态显示页面内提示且在初始化后保留", async () => {
    renderLoginWithNotice();

    expect(await screen.findByAltText("登录验证码")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "登录已过期，请重新登录",
    );
    expect(authMocks.startLoginSession).toHaveBeenCalledTimes(1);
  });

  it("刷新验证码时清除登录过期提示且不重新初始化待登录会话", async () => {
    const user = userEvent.setup();
    authMocks.fetchLoginCaptcha.mockResolvedValue(NEXT_CAPTCHA_IMAGE);
    renderLoginWithNotice();
    await screen.findByAltText("登录验证码");
    expect(screen.getByText("登录已过期，请重新登录")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "刷新验证码" }));

    await waitFor(() => {
      expect(
        screen.queryByText("登录已过期，请重新登录"),
      ).not.toBeInTheDocument();
    });
    expect(authMocks.fetchLoginCaptcha).toHaveBeenCalledTimes(1);
    expect(authMocks.startLoginSession).toHaveBeenCalledTimes(1);
  });

  it("重新开始登录时清除登录过期提示", async () => {
    const user = userEvent.setup();
    authMocks.startLoginSession
      .mockResolvedValueOnce({ login_id: "login-1", image_base64: CAPTCHA_IMAGE })
      .mockResolvedValueOnce({
        login_id: "login-2",
        image_base64: NEXT_CAPTCHA_IMAGE,
      });
    renderLoginWithNotice();
    await screen.findByAltText("登录验证码");
    expect(screen.getByText("登录已过期，请重新登录")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "重新开始登录" }));

    await waitFor(() => {
      expect(
        screen.queryByText("登录已过期，请重新登录"),
      ).not.toBeInTheDocument();
    });
    expect(authMocks.startLoginSession).toHaveBeenCalledTimes(2);
  });

  it("提交登录时清除登录过期提示并继续登录流程", async () => {
    const user = userEvent.setup();
    authMocks.login.mockResolvedValue({
      token: "token-1",
      expires_at: "2026-12-20T10:00:00Z",
    });
    renderLoginWithNotice();
    await screen.findByAltText("登录验证码");
    expect(screen.getByText("登录已过期，请重新登录")).toBeInTheDocument();

    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "登录并获取课程" }));

    expect(await screen.findByText("评教课程入口")).toBeInTheDocument();
    expect(
      screen.queryByText("登录已过期，请重新登录"),
    ).not.toBeInTheDocument();
    expect(authMocks.login).toHaveBeenCalledTimes(1);
  });
});
