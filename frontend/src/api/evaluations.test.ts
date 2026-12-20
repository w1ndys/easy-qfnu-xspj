import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyEvaluationPreset,
  getEvaluationDetail,
  listEvaluations,
  submitEvaluation,
} from "./evaluations";
import { setAuthToken } from "./authToken";

const fetchMock =
  vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();

describe("evaluations API", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("使用当前会话请求课程列表并返回摘要数组", async () => {
    setAuthToken("token-1");
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            id: "0",
            course_name: "匿名课程 A",
            teacher_name: "匿名教师 A",
            status: "未评",
          },
        ]),
        { status: 200 },
      ),
    );

    await expect(listEvaluations()).resolves.toEqual([
      {
        id: "0",
        course_name: "匿名课程 A",
        teacher_name: "匿名教师 A",
        status: "未评",
      },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/evaluations",
      expect.objectContaining({
        headers: expect.any(Headers),
      }),
    );
    const options = fetchMock.mock.calls[0]?.[1];
    expect((options?.headers as Headers).get("Authorization")).toBe(
      "Bearer token-1",
    );
  });

  it("使用 Bearer 请求编码后的课程详情", async () => {
    setAuthToken("token-1");
    const detail = {
      id: "课程/1",
      course_name: "匿名课程 A",
      teacher_name: "匿名教师 A",
      indicators: [
        {
          id: "i1",
          title: "师德师风",
          options: [{ option_id: "i1-a", label: "优", score: 10 }],
        },
      ],
      selections: { i1: "i1-a" },
      total_score: 10,
    };
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(detail), { status: 200 }),
    );

    await expect(getEvaluationDetail("课程/1")).resolves.toEqual(detail);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/evaluations/%E8%AF%BE%E7%A8%8B%2F1",
    );
    const options = fetchMock.mock.calls[0]?.[1];
    expect((options?.headers as Headers).get("Authorization")).toBe(
      "Bearer token-1",
    );
  });

  it("携带 Bearer 和目标分数请求课程预设", async () => {
    setAuthToken("token-1");
    const preset = {
      selections: { i1: "i1-b" },
      total_score: 98,
    };
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(preset), { status: 200 }),
    );

    await expect(applyEvaluationPreset("课程/1", 98)).resolves.toEqual(preset);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/evaluations/%E8%AF%BE%E7%A8%8B%2F1/preset",
    );
    const options = fetchMock.mock.calls[0]?.[1];
    expect(options?.method).toBe("POST");
    expect(options?.body).toBe(JSON.stringify({ target_score: 98 }));
    expect((options?.headers as Headers).get("Authorization")).toBe(
      "Bearer token-1",
    );
    expect((options?.headers as Headers).get("Content-Type")).toBe(
      "application/json",
    );
  });

  it("携带 Bearer 和当前选择提交当前课程", async () => {
    setAuthToken("token-1");
    const selections = { i1: "i1-a", i2: "i2-b" };
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: true, message: "保存成功" }), {
        status: 200,
      }),
    );

    await expect(submitEvaluation("课程/1", selections)).resolves.toEqual({
      ok: true,
      message: "保存成功",
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/evaluations/%E8%AF%BE%E7%A8%8B%2F1/submit",
    );
    const options = fetchMock.mock.calls[0]?.[1];
    expect(options?.method).toBe("POST");
    expect(options?.body).toBe(JSON.stringify({ selections }));
    expect((options?.headers as Headers).get("Authorization")).toBe(
      "Bearer token-1",
    );
    expect((options?.headers as Headers).get("Content-Type")).toBe(
      "application/json",
    );
  });
});
