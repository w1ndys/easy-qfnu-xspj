export interface EvaluationSummary {
  id: string;
  course_name: string;
  teacher_name: string;
  status?: string | null;
}

export interface EvaluationOption {
  option_id: string;
  label: string;
  score: number;
}

export interface EvaluationIndicator {
  id: string;
  title: string;
  options: EvaluationOption[];
}

export interface EvaluationDetail {
  id: string;
  course_name: string;
  teacher_name: string;
  indicators: EvaluationIndicator[];
  selections: Record<string, string>;
  total_score: number;
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json", ...options.headers },
    ...options,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(data?.detail || "请求失败", response.status);
  }
  return response.json() as Promise<T>;
}

export function getSessionId() {
  return localStorage.getItem("qfnu_session_id") || "";
}

export function setSessionId(sessionId: string) {
  localStorage.setItem("qfnu_session_id", sessionId);
}

export function clearSessionId() {
  localStorage.removeItem("qfnu_session_id");
}

export function isSessionExpiredError(error: unknown) {
  return error instanceof ApiError && (error.status === 401 || error.status === 404);
}

export async function createSession() {
  const data = await request<{ session_id: string }>("/api/sessions", { method: "POST" });
  setSessionId(data.session_id);
  return data.session_id;
}

export async function ensureSession() {
  return getSessionId() || createSession();
}

export async function fetchCaptcha(sessionId: string) {
  return request<{ image_base64: string }>(`/api/sessions/${sessionId}/captcha`);
}

export async function login(sessionId: string, account: string, password: string, captcha: string) {
  return request<{ ok: boolean; message: string }>(`/api/sessions/${sessionId}/login`, {
    method: "POST",
    body: JSON.stringify({ account, password, captcha }),
  });
}

export async function listEvaluations(sessionId: string) {
  return request<EvaluationSummary[]>(`/api/sessions/${sessionId}/evaluations`);
}

export async function getEvaluationDetail(sessionId: string, id: string) {
  return request<EvaluationDetail>(`/api/sessions/${sessionId}/evaluations/${id}`);
}

export async function buildPreset(sessionId: string, id: string, targetScore: number) {
  return request<{ selections: Record<string, string>; total_score: number }>(
    `/api/sessions/${sessionId}/evaluations/${id}/preset`,
    {
      method: "POST",
      body: JSON.stringify({ target_score: targetScore }),
    },
  );
}

export async function submitEvaluation(
  sessionId: string,
  id: string,
  selections: Record<string, string>,
) {
  return request<{ ok: boolean; message: string }>(
    `/api/sessions/${sessionId}/evaluations/${id}/submit`,
    {
      method: "POST",
      body: JSON.stringify({ selections }),
    },
  );
}
