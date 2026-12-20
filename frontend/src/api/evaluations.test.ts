import { beforeEach, describe, expect, it, vi } from "vitest";
import { listEvaluations } from "./evaluations";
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

});
