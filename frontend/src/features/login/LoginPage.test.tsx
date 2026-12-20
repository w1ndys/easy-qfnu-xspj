import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/http";
import { LoginPage } from "./LoginPage";

const sessionMocks = vi.hoisted(() => ({
  clearSessionId: vi.fn<() => void>(),
  createSession: vi.fn<() => Promise<string>>(),
  fetchCaptcha: vi.fn<(sessionId: string) => Promise<string>>(),
  getSessionId: vi.fn<() => string>(),
  isSessionExpiredError: vi.fn<(error: unknown) => boolean>(),
}));

vi.mock("../../api/sessions", () => sessionMocks);

const CAPTCHA_IMAGE = "data:image/jpeg;base64,captcha-image";

function renderLoginPage() {
  return render(
    <MemoryRouter initialEntries={["/login"]}>
      <LoginPage />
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
    expect(screen.queryByText(/临时版本|页面不美观|会自动休眠/)).not.toBeInTheDocument();
  });
});
