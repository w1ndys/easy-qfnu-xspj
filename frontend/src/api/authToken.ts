const AUTH_TOKEN_STORAGE_KEY = "qfnu_auth_token";
const DEMO_MODE_STORAGE_KEY = "qfnu_demo_mode";

export function getAuthToken(): string {
  return sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY) ?? "";
}

export function setAuthToken(token: string): void {
  sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
}

export function clearAuthToken(): void {
  sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  sessionStorage.removeItem(DEMO_MODE_STORAGE_KEY);
}

export function isDemoMode(): boolean {
  return sessionStorage.getItem(DEMO_MODE_STORAGE_KEY) === "1";
}

export function setDemoMode(enabled: boolean): void {
  if (enabled) {
    sessionStorage.setItem(DEMO_MODE_STORAGE_KEY, "1");
  } else {
    sessionStorage.removeItem(DEMO_MODE_STORAGE_KEY);
  }
}
