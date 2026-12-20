import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./http";
import {
  clearSessionId,
  createSession,
  fetchCaptcha,
  getSessionId,
  isSessionExpiredError,
  login,
} from "./sessions";

const fetchMock =
  vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();

describe("sessions API", () => {
  function installFetchMock() {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  }

  it("创建会话后只持久化会话标识", async () => {
    installFetchMock();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ session_id: "session-123" }), { status: 200 }),
    );

    await expect(createSession()).resolves.toBe("session-123");
    expect(getSessionId()).toBe("session-123");
    expect(localStorage.length).toBe(1);
    expect(localStorage.key(0)).toBe("qfnu_session_id");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/sessions",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("读取并清除本地会话标识", () => {
    localStorage.setItem("qfnu_session_id", "session-old");

    expect(getSessionId()).toBe("session-old");
    clearSessionId();
    expect(getSessionId()).toBe("");
  });

  it("获取当前会话验证码 data URI", async () => {
    installFetchMock();
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ image_base64: "data:image/jpeg;base64,abc" }),
        { status: 200 },
      ),
    );

    await expect(fetchCaptcha("session-123")).resolves.toBe(
      "data:image/jpeg;base64,abc",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/sessions/session-123/captcha",
      expect.any(Object),
    );
  });

  it("提交登录请求并返回后端结果", async () => {
    installFetchMock();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: true, message: "登录成功" }), { status: 200 }),
    );

    await expect(
      login("session-123", {
        account: "test-account",
        password: "test-password",
        captcha: "ABCD",
      }),
    ).resolves.toEqual({ ok: true, message: "登录成功" });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/sessions/session-123/login",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          account: "test-account",
          password: "test-password",
          captcha: "ABCD",
        }),
      }),
    );
  });

  it("只把 401 和 404 识别为会话失效", () => {
    expect(isSessionExpiredError(new ApiError("过期", 404))).toBe(true);
    expect(isSessionExpiredError(new ApiError("请先登录", 401))).toBe(true);
    expect(isSessionExpiredError(new ApiError("验证码错误", 400))).toBe(false);
    expect(isSessionExpiredError(new Error("network"))).toBe(false);
  });
});
