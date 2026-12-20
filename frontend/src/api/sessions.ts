import { ApiError, request } from "./http";

const SESSION_STORAGE_KEY = "qfnu_session_id";

export interface CreateSessionResponse {
  session_id: string;
}

export interface CaptchaResponse {
  image_base64: string;
}

export interface LoginRequest {
  account: string;
  password: string;
  captcha: string;
}

export interface LoginResponse {
  ok: boolean;
  message: string;
}

export function getSessionId(): string {
  return localStorage.getItem(SESSION_STORAGE_KEY) ?? "";
}

export function setSessionId(sessionId: string): void {
  localStorage.setItem(SESSION_STORAGE_KEY, sessionId);
}

export function clearSessionId(): void {
  localStorage.removeItem(SESSION_STORAGE_KEY);
}

export function isSessionExpiredError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 404);
}

export async function createSession(): Promise<string> {
  const data = await request<CreateSessionResponse>("/api/sessions", { method: "POST" });
  setSessionId(data.session_id);
  return data.session_id;
}

export async function fetchCaptcha(sessionId: string): Promise<string> {
  const data = await request<CaptchaResponse>(`/api/sessions/${sessionId}/captcha`);
  return data.image_base64;
}

export async function login(
  sessionId: string,
  payload: LoginRequest,
): Promise<LoginResponse> {
  return request<LoginResponse>(`/api/sessions/${sessionId}/login`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
