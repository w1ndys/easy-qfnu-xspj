const DEFAULT_NETWORK_ERROR = "网络连接失败，请检查网络后重试";
const INVALID_RESPONSE_ERROR = "服务响应格式异常，请稍后重试";

export class ApiError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function readErrorDetail(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null || !("detail" in payload)) {
    return null;
  }

  const detail = (payload as { detail?: unknown }).detail;
  if (typeof detail !== "string" || detail.trim() === "") {
    return null;
  }

  return detail;
}

function buildHeaders(options: RequestInit): Headers {
  const headers = new Headers(options.headers);
  if (options.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return headers;
}

export async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { ...options, headers: buildHeaders(options) });
  } catch {
    throw new ApiError(DEFAULT_NETWORK_ERROR, null);
  }

  let text: string;
  try {
    text = await response.text();
  } catch {
    throw new ApiError(DEFAULT_NETWORK_ERROR, response.status);
  }

  let payload: unknown = null;
  if (text !== "") {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      if (response.ok) {
        throw new ApiError(INVALID_RESPONSE_ERROR, response.status);
      }
    }
  }

  if (!response.ok) {
    const detail = readErrorDetail(payload);
    throw new ApiError(detail ?? `请求失败（${response.status}）`, response.status);
  }

  return payload as T;
}
