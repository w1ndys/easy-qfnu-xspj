import { ApiError, authorizedRequest, request } from "./http";
import {
  clearAuthToken,
  setAuthToken,
  setDemoMode,
} from "./authToken";

export interface LoginSessionResponse {
  login_id: string;
  image_base64: string;
}

export interface CaptchaResponse {
  image_base64: string;
}

export interface AuthLoginRequest {
  login_id: string;
  account: string;
  password: string;
  captcha: string;
}

export interface AuthTokenResponse {
  token: string;
  expires_at: string;
  is_demo?: boolean;
}

export function isAuthExpiredError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

export async function startLoginSession(): Promise<LoginSessionResponse> {
  return request<LoginSessionResponse>("/api/auth/login-sessions", {
    method: "POST",
  });
}

export async function fetchLoginCaptcha(loginId: string): Promise<string> {
  const data = await request<CaptchaResponse>(
    `/api/auth/login-sessions/${encodeURIComponent(loginId)}/captcha`,
  );
  return data.image_base64;
}

export async function login(
  payload: AuthLoginRequest,
): Promise<AuthTokenResponse> {
  const data = await request<AuthTokenResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  persistAuth(data);
  return data;
}

export async function startDemoLogin(): Promise<AuthTokenResponse> {
  const data = await request<AuthTokenResponse>("/api/auth/demo-login", {
    method: "POST",
  });
  persistAuth(data);
  return data;
}

function persistAuth(data: AuthTokenResponse): void {
  setAuthToken(data.token);
  setDemoMode(data.is_demo === true);
}

export async function logout(): Promise<void> {
  try {
    await authorizedRequest<{ ok: boolean; message: string }>(
      "/api/auth/logout",
      { method: "POST" },
    );
  } finally {
    clearAuthToken();
  }
}
