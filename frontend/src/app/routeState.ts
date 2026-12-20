export const SESSION_EXPIRED_NOTICE = "session-expired";

export interface LoginRouteState {
  notice?: typeof SESSION_EXPIRED_NOTICE;
}
