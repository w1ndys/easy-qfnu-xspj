import { clearAuthToken, getAuthToken } from "./authToken";

const DEFAULT_NETWORK_ERROR = "网络连接失败，请检查网络后重试";
const INVALID_RESPONSE_ERROR = "服务响应格式异常，请稍后重试";
const REQUEST_TIMEOUT_ERROR = "请求超时，请稍后重试";
const DEFAULT_TIMEOUT_MS = 30_000;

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

export async function request<T>(
  url: string,
  options: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let response: Response;
  let text: string;
  try {
    response = await fetch(url, {
      ...options,
      headers: buildHeaders(options),
      signal: controller.signal,
    });
    text = await response.text();
  } catch {
    if (timedOut) {
      throw new ApiError(REQUEST_TIMEOUT_ERROR, null);
    }
    throw new ApiError(DEFAULT_NETWORK_ERROR, null);
  } finally {
    window.clearTimeout(timeoutId);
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

export async function authorizedRequest<T>(
  url: string,
  options: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  const token = getAuthToken();
  if (token === "") {
    throw new ApiError("登录已过期，请重新登录", 401);
  }

  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${token}`);

  try {
    return await request<T>(url, { ...options, headers }, timeoutMs);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      clearAuthToken();
    }
    throw error;
  }
}
