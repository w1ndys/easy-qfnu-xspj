import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

import { useLoginFlow } from "./useLoginFlow";

describe("useLoginFlow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionMocks.isSessionExpiredError.mockReturnValue(false);
  });

  it("初始化进行中再次触发时只发送一个验证码请求", async () => {
    sessionMocks.getSessionId.mockReturnValue("session-existing");

    let resolveCaptcha: (image: string) => void = () => undefined;
    const pendingCaptcha = new Promise<string>((resolve) => {
      resolveCaptcha = resolve;
    });
    sessionMocks.fetchCaptcha.mockReturnValue(pendingCaptcha);

    const { result } = renderHook(() => useLoginFlow());
    let firstRequest: Promise<void> = Promise.resolve();
    let secondRequest: Promise<void> = Promise.resolve();

    await act(async () => {
      firstRequest = result.current.retry();
      secondRequest = result.current.retry();
    });

    expect(sessionMocks.fetchCaptcha).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("preparing");

    await act(async () => {
      resolveCaptcha("data:image/jpeg;base64,new");
      await Promise.all([firstRequest, secondRequest]);
    });

    expect(result.current.status).toBe("ready");
    expect(result.current.captchaImage).toBe("data:image/jpeg;base64,new");
  });

  it("刷新验证码进行中再次触发时只发送一个验证码请求", async () => {
    sessionMocks.getSessionId.mockReturnValue("session-existing");

    let resolveCaptcha: (image: string) => void = () => undefined;
    const pendingCaptcha = new Promise<string>((resolve) => {
      resolveCaptcha = resolve;
    });
    sessionMocks.fetchCaptcha.mockReturnValue(pendingCaptcha);

    const { result } = renderHook(() => useLoginFlow());
    let firstRequest: Promise<void> = Promise.resolve();
    let secondRequest: Promise<void> = Promise.resolve();

    await act(async () => {
      firstRequest = result.current.refreshCaptcha();
      secondRequest = result.current.refreshCaptcha();
    });

    expect(sessionMocks.fetchCaptcha).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("preparing");

    await act(async () => {
      resolveCaptcha("data:image/jpeg;base64,refreshed");
      await Promise.all([firstRequest, secondRequest]);
    });

    expect(result.current.status).toBe("ready");
    expect(result.current.captchaImage).toBe("data:image/jpeg;base64,refreshed");
  });

  it("重新创建会话进行中再次触发时只创建一个新会话", async () => {
    sessionMocks.getSessionId.mockReturnValue("session-old");

    let resolveSession: (sessionId: string) => void = () => undefined;
    const pendingSession = new Promise<string>((resolve) => {
      resolveSession = resolve;
    });
    sessionMocks.createSession.mockReturnValue(pendingSession);
    sessionMocks.fetchCaptcha.mockResolvedValue("data:image/jpeg;base64,recreated");

    const { result } = renderHook(() => useLoginFlow());
    let firstRequest: Promise<void> = Promise.resolve();
    let secondRequest: Promise<void> = Promise.resolve();

    await act(async () => {
      firstRequest = result.current.recreateSession();
      secondRequest = result.current.recreateSession();
    });

    expect(sessionMocks.clearSessionId).toHaveBeenCalledTimes(1);
    expect(sessionMocks.createSession).toHaveBeenCalledTimes(1);
    expect(sessionMocks.fetchCaptcha).not.toHaveBeenCalled();

    await act(async () => {
      resolveSession("session-new");
      await Promise.all([firstRequest, secondRequest]);
    });

    expect(sessionMocks.fetchCaptcha).toHaveBeenCalledTimes(1);
    expect(sessionMocks.fetchCaptcha).toHaveBeenCalledWith("session-new");
    expect(result.current.status).toBe("ready");
  });

  it("登录提交进行中再次触发时只发送一个登录请求", async () => {
    sessionMocks.getSessionId.mockReturnValue("session-existing");
    sessionMocks.fetchCaptcha.mockResolvedValue("data:image/jpeg;base64,captcha");

    let resolveLogin: (result: { ok: boolean; message: string }) => void = () => undefined;
    const pendingLogin = new Promise<{ ok: boolean; message: string }>((resolve) => {
      resolveLogin = resolve;
    });
    sessionMocks.login.mockReturnValue(pendingLogin);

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

    expect(sessionMocks.login).toHaveBeenCalledTimes(1);
    expect(result.current.submitting).toBe(true);

    let results: boolean[] = [];
    await act(async () => {
      resolveLogin({ ok: true, message: "登录成功" });
      results = await Promise.all([firstRequest, secondRequest]);
    });

    expect(results).toEqual([true, false]);
    expect(result.current.submitting).toBe(false);
  });
});
