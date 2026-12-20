import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchLoginCaptcha,
  isAuthExpiredError,
  login,
  logout,
  startDemoLogin,
  startLoginSession,
} from "./auth";
import { ApiError } from "./http";
import {
  getAuthToken,
  isDemoMode,
  setAuthToken,
  setDemoMode,
} from "./authToken";

const fetchMock =
  vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();

describe("auth API", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    sessionStorage.clear();
  });

  it("创建待登录会话并返回 login_id 与验证码", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ login_id: "login-1", image_base64: "captcha-image" }),
        { status: 201 },
      ),
    );

    await expect(startLoginSession()).resolves.toEqual({
      login_id: "login-1",
      image_base64: "captcha-image",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/login-sessions",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("使用 login_id 刷新验证码", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ image_base64: "new-captcha" }), {
        status: 200,
      }),
    );

    await expect(fetchLoginCaptcha("login-1")).resolves.toBe("new-captcha");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/login-sessions/login-1/captcha",
      expect.any(Object),
    );
  });

  it("登录成功后只把认证密钥写入 sessionStorage", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          token: "token-1",
          expires_at: "2026-12-20T10:00:00Z",
        }),
        { status: 200 },
      ),
    );

    const result = await login({
      login_id: "login-1",
      account: "test-account",
      password: "test-password",
      captcha: "ABCD",
    });

    expect(result.token).toBe("token-1");
    expect(getAuthToken()).toBe("token-1");
    expect(isDemoMode()).toBe(false);
    expect(sessionStorage.getItem("qfnu_session_id")).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it("演示登录写入普通 token 和演示模式标志", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          token: "demo-token",
          expires_at: "2026-12-20T10:00:00Z",
          is_demo: true,
        }),
        { status: 200 },
      ),
    );

    await expect(startDemoLogin()).resolves.toMatchObject({
      token: "demo-token",
      is_demo: true,
    });
    expect(getAuthToken()).toBe("demo-token");
    expect(isDemoMode()).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/demo-login",
      expect.objectContaining({ method: "POST" }),
    );
    expect(localStorage.length).toBe(0);
  });

  it("真实登录会清除遗留的演示模式标志", async () => {
    setDemoMode(true);
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          token: "real-token",
          expires_at: "2026-12-20T10:00:00Z",
          is_demo: false,
        }),
        { status: 200 },
      ),
    );

    await login({
      login_id: "login-1",
      account: "test-account",
      password: "test-password",
      captcha: "ABCD",
    });

    expect(getAuthToken()).toBe("real-token");
    expect(isDemoMode()).toBe(false);
  });

  it("退出登录时发送 Bearer 请求并清除 token", async () => {
    setAuthToken("token-1");
    setDemoMode(true);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: true, message: "已退出登录" }), {
        status: 200,
      }),
    );

    await logout();

    expect(getAuthToken()).toBe("");
    expect(isDemoMode()).toBe(false);
    const options = fetchMock.mock.calls[0]?.[1];
    expect((options?.headers as Headers).get("Authorization")).toBe(
      "Bearer token-1",
    );
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/auth/logout");
  });

  it("退出请求失败时仍清除本地 token", async () => {
    setAuthToken("token-1");
    setDemoMode(true);
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(logout()).rejects.toBeInstanceOf(ApiError);
    expect(getAuthToken()).toBe("");
    expect(isDemoMode()).toBe(false);
  });

  it("只把 401 判定为认证失效", () => {
    expect(isAuthExpiredError(new ApiError("过期", 401))).toBe(true);
    expect(isAuthExpiredError(new ApiError("不存在", 404))).toBe(false);
    expect(isAuthExpiredError(new ApiError("业务错误", 400))).toBe(false);
    expect(isAuthExpiredError(new Error("network"))).toBe(false);
  });
});
