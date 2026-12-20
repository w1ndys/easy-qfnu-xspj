import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const sessionMocks = vi.hoisted(() => ({
  clearSessionId: vi.fn<() => void>(),
  createSession: vi.fn<() => Promise<string>>(),
  fetchCaptcha: vi.fn<(sessionId: string) => Promise<string>>(),
  getSessionId: vi.fn<() => string>(),
  isSessionExpiredError: vi.fn<(error: unknown) => boolean>(),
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
});
