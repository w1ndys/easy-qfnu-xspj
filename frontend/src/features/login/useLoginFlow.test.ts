import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/http";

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
}));

vi.mock("../../api/auth", () => authMocks);

import { useLoginFlow } from "./useLoginFlow";

describe("useLoginFlow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("初始化创建待登录会话并加载验证码", async () => {
    authMocks.startLoginSession.mockResolvedValue({
      login_id: "login-1",
      image_base64: "data:image/jpeg;base64,first",
    });

    const { result } = renderHook(() => useLoginFlow());
    await act(async () => {
      await result.current.initialize();
    });

    expect(result.current.status).toBe("ready");
    expect(result.current.captchaImage).toBe("data:image/jpeg;base64,first");
    expect(authMocks.startLoginSession).toHaveBeenCalledTimes(1);
    expect(authMocks.fetchLoginCaptcha).not.toHaveBeenCalled();
  });

  it("初始化进行中重复触发只创建一个待登录会话", async () => {
    let resolveLogin: (value: { login_id: string; image_base64: string }) => void =
      () => undefined;
    authMocks.startLoginSession.mockReturnValue(
      new Promise((resolve) => {
        resolveLogin = resolve;
      }),
    );

    const { result } = renderHook(() => useLoginFlow());
    let firstRequest: Promise<void> = Promise.resolve();
    let secondRequest: Promise<void> = Promise.resolve();

    await act(async () => {
      firstRequest = result.current.initialize();
      secondRequest = result.current.initialize();
    });

    expect(authMocks.startLoginSession).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("preparing");

    await act(async () => {
      resolveLogin({ login_id: "login-1", image_base64: "captcha" });
      await Promise.all([firstRequest, secondRequest]);
    });

    expect(result.current.status).toBe("ready");
    expect(result.current.captchaImage).toBe("captcha");
  });

  it("刷新验证码使用当前 login_id", async () => {
    authMocks.startLoginSession.mockResolvedValue({
      login_id: "login-1",
      image_base64: "captcha-1",
    });
    authMocks.fetchLoginCaptcha.mockResolvedValue("captcha-2");

    const { result } = renderHook(() => useLoginFlow());
    await act(async () => {
      await result.current.initialize();
    });
    await act(async () => {
      await result.current.refreshCaptcha();
    });

    expect(authMocks.fetchLoginCaptcha).toHaveBeenCalledWith("login-1");
    expect(result.current.captchaImage).toBe("captcha-2");
    expect(authMocks.startLoginSession).toHaveBeenCalledTimes(1);
  });

  it("刷新时 login_id 失效会自动重建一次并切换新会话", async () => {
    authMocks.startLoginSession
      .mockResolvedValueOnce({ login_id: "login-old", image_base64: "captcha-old" })
      .mockResolvedValueOnce({ login_id: "login-new", image_base64: "captcha-new" });
    authMocks.fetchLoginCaptcha
      .mockRejectedValueOnce(new ApiError("登录会话不存在或已过期", 404))
      .mockResolvedValueOnce("captcha-refreshed");

    const { result } = renderHook(() => useLoginFlow());
    await act(async () => {
      await result.current.initialize();
    });
    await act(async () => {
      await result.current.refreshCaptcha();
    });

    expect(result.current.captchaImage).toBe("captcha-new");
    expect(authMocks.startLoginSession).toHaveBeenCalledTimes(2);

    await act(async () => {
      await result.current.refreshCaptcha();
    });
    expect(authMocks.fetchLoginCaptcha).toHaveBeenLastCalledWith("login-new");
    expect(result.current.captchaImage).toBe("captcha-refreshed");
  });

  it("重新创建会话会请求新的待登录会话并替换旧 login_id", async () => {
    authMocks.startLoginSession
      .mockResolvedValueOnce({ login_id: "login-1", image_base64: "captcha-1" })
      .mockResolvedValueOnce({ login_id: "login-2", image_base64: "captcha-2" });
    authMocks.fetchLoginCaptcha.mockResolvedValue("captcha-3");

    const { result } = renderHook(() => useLoginFlow());
    await act(async () => {
      await result.current.initialize();
    });
    await act(async () => {
      await result.current.recreateSession();
    });
    await act(async () => {
      await result.current.refreshCaptcha();
    });

    expect(authMocks.startLoginSession).toHaveBeenCalledTimes(2);
    expect(authMocks.fetchLoginCaptcha).toHaveBeenCalledWith("login-2");
    expect(result.current.captchaImage).toBe("captcha-3");
  });

  it("登录提交进行中再次触发时只发送一个登录请求", async () => {
    authMocks.startLoginSession.mockResolvedValue({
      login_id: "login-1",
      image_base64: "captcha",
    });
    let resolveLogin: (value: { token: string; expires_at: string }) => void =
      () => undefined;
    authMocks.login.mockReturnValue(
      new Promise((resolve) => {
        resolveLogin = resolve;
      }),
    );

    const { result } = renderHook(() => useLoginFlow());
    await act(async () => {
      await result.current.initialize();
    });
    act(() => {
      result.current.setAccount("test-account");
      result.current.setPassword("test-password");
      result.current.setCaptcha("ABCD");
    });

    let firstRequest: Promise<boolean> = Promise.resolve(false);
    let secondRequest: Promise<boolean> = Promise.resolve(false);
    await act(async () => {
      firstRequest = result.current.submitLogin();
      secondRequest = result.current.submitLogin();
    });

    expect(authMocks.login).toHaveBeenCalledTimes(1);
    expect(result.current.submitting).toBe(true);

    let results: boolean[] = [];
    await act(async () => {
      resolveLogin({ token: "token-1", expires_at: "2026-12-20T10:00:00Z" });
      results = await Promise.all([firstRequest, secondRequest]);
    });

    expect(results).toEqual([true, false]);
    expect(result.current.submitting).toBe(false);
  });
});
