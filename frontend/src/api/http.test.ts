import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, request } from "./http";

const fetchMock =
  vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();

describe("request", () => {
  afterEach(() => {
    fetchMock.mockReset();
  });

  function installFetchMock() {
    vi.stubGlobal("fetch", fetchMock);
  }

  it("解析成功响应并返回 JSON 数据", async () => {
    installFetchMock();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(request<{ ok: boolean }>("/api/health")).resolves.toEqual({ ok: true });
  });

  it("为带请求体的请求设置 JSON Content-Type", async () => {
    installFetchMock();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));

    await request("/api/sessions", { method: "POST", body: "{}" });

    const options = fetchMock.mock.calls[0]?.[1];
    expect(options?.headers).toBeInstanceOf(Headers);
    expect((options?.headers as Headers).get("Content-Type")).toBe("application/json");
  });

  it("保留后端返回的中文错误详情", async () => {
    installFetchMock();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ detail: "验证码错误，请刷新后重试" }), { status: 400 }),
    );

    await expect(request("/api/login")).rejects.toMatchObject({
      name: "ApiError",
      status: 400,
      message: "验证码错误，请刷新后重试",
    });
  });

  it("将非 JSON 错误响应转换为通用中文错误", async () => {
    installFetchMock();
    fetchMock.mockResolvedValue(
      new Response("<html>bad gateway</html>", { status: 502 }),
    );

    await expect(request("/api/health")).rejects.toMatchObject({
      name: "ApiError",
      status: 502,
      message: "请求失败（502）",
    });
  });

  it("成功响应不是 JSON 时报告响应格式错误", async () => {
    installFetchMock();
    fetchMock.mockResolvedValue(new Response("<html>unexpected</html>", { status: 200 }));

    const error = await request("/api/health").catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 200,
      message: "服务响应格式异常，请稍后重试",
    });
  });

  it("网络连接失败时返回无 HTTP 状态的中文错误", async () => {
    installFetchMock();
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(request("/api/health")).rejects.toMatchObject({
      name: "ApiError",
      status: null,
      message: "网络连接失败，请检查网络后重试",
    });
  });

  it("请求超过时限时中止并返回中文超时错误", async () => {
    installFetchMock();
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );

    await expect(request("/api/slow", {}, 5)).rejects.toMatchObject({
      name: "ApiError",
      status: null,
      message: "请求超时，请稍后重试",
    });
  });
});
