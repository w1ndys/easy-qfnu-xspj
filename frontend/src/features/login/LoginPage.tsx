import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Button, SpinLoading } from "antd-mobile";
import { useLocation, useNavigate } from "react-router-dom";
import { startDemoLogin } from "../../api/auth";
import {
  SESSION_EXPIRED_NOTICE,
  type LoginRouteState,
} from "../../app/routeState";
import styles from "./LoginPage.module.css";
import { useLoginFlow } from "./useLoginFlow";

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const accountInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const captchaInputRef = useRef<HTMLInputElement>(null);
  const [demoSubmitting, setDemoSubmitting] = useState(false);
  const [demoError, setDemoError] = useState("");
  const {
    account,
    password,
    captcha,
    captchaImage,
    status,
    errorMessage,
    submitting,
    submitErrorMessage,
    fieldErrors,
    setAccount,
    setPassword,
    setCaptcha,
    initialize,
    refreshCaptcha,
    recreateSession,
    submitLogin,
    retry,
  } = useLoginFlow();

  useEffect(() => {
    void initialize();
  }, [initialize]);

  useEffect(() => {
    if (fieldErrors.account) {
      accountInputRef.current?.focus();
    } else if (fieldErrors.password) {
      passwordInputRef.current?.focus();
    } else if (fieldErrors.captcha) {
      captchaInputRef.current?.focus();
    }
  }, [fieldErrors]);

  const routeState = location.state as LoginRouteState | null;
  const showSessionExpiredNotice = routeState?.notice === SESSION_EXPIRED_NOTICE;

  function clearSessionExpiredNotice() {
    if (showSessionExpiredNotice) {
      navigate("/login", { replace: true, state: null });
    }
  }

  const isPreparing = status === "preparing";
  const isReady = status === "ready";
  const isError = status === "error";
  const authBusy = submitting || demoSubmitting;
  const isBusy = isPreparing || authBusy;
  const statusText = submitting
    ? "正在登录"
    : isPreparing
      ? "正在加载验证码"
      : isReady
        ? "验证码已加载"
        : "验证码加载失败";
  const captchaButtonLabel = isPreparing
    ? "正在加载验证码"
    : isError
      ? "重试加载验证码"
      : "刷新验证码";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (demoSubmitting) {
      return;
    }
    clearSessionExpiredNotice();
    setDemoError("");
    const succeeded = await submitLogin();
    if (succeeded) {
      navigate("/evaluations", { replace: true });
    }
  }

  async function handleDemoLogin() {
    if (demoSubmitting || submitting) {
      return;
    }

    clearSessionExpiredNotice();
    setDemoError("");
    setDemoSubmitting(true);
    try {
      await startDemoLogin();
      navigate("/evaluations", { replace: true });
    } catch (error) {
      setDemoError(
        error instanceof Error ? error.message : "进入演示模式失败，请稍后重试",
      );
    } finally {
      setDemoSubmitting(false);
    }
  }

  function isPlainEnter(event: KeyboardEvent<HTMLInputElement>): boolean {
    return event.key === "Enter" && !event.nativeEvent.isComposing;
  }

  function handleAccountKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!isPlainEnter(event)) {
      return;
    }
    event.preventDefault();
    passwordInputRef.current?.focus();
  }

  function handlePasswordKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!isPlainEnter(event)) {
      return;
    }
    event.preventDefault();
    captchaInputRef.current?.focus();
  }

  function handleCaptchaKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!isPlainEnter(event)) {
      return;
    }
    event.preventDefault();
    if (!isReady || authBusy) {
      return;
    }
    event.currentTarget.form?.requestSubmit();
  }

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.brandBar}>
          <h1 className={styles.brandName}>曲奇评教助手</h1>
          <p className={styles.supportStatement}>
            本服务由微信公众号【曲奇味卷卷】提供技术支持
          </p>
        </header>

        <section className={styles.content} aria-label="教务登录表单">
          {showSessionExpiredNotice ? (
            <p className={styles.sessionNotice} role="alert">
              登录已过期，请重新登录
            </p>
          ) : null}
          <form
            className={styles.form}
            onSubmit={(event) => {
              void handleSubmit(event);
            }}
            aria-busy={submitting}
            noValidate
          >
            <div className={styles.field}>
              <label className={styles.label} htmlFor="login-account">
                教务账号
              </label>
              <div className={styles.inputSurface}>
                <input
                  ref={accountInputRef}
                  className={styles.nativeInput}
                  id="login-account"
                  name="username"
                  type="text"
                  value={account}
                  onChange={(event) => setAccount(event.target.value)}
                  onKeyDown={handleAccountKeyDown}
                  placeholder="请输入教务账号"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  inputMode="text"
                  enterKeyHint="next"
                  disabled={authBusy}
                  aria-invalid={Boolean(fieldErrors.account)}
                  aria-describedby={fieldErrors.account ? "login-account-error" : undefined}
                />
              </div>
              {fieldErrors.account ? (
                <p className={styles.fieldError} id="login-account-error">
                  {fieldErrors.account}
                </p>
              ) : null}
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="login-password">
                密码
              </label>
              <div className={styles.inputSurface}>
                <input
                  ref={passwordInputRef}
                  className={styles.nativeInput}
                  id="login-password"
                  name="password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  onKeyDown={handlePasswordKeyDown}
                  placeholder="请输入教务密码"
                  autoComplete="current-password"
                  enterKeyHint="next"
                  disabled={authBusy}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={
                    fieldErrors.password ? "login-password-error" : undefined
                  }
                />
              </div>
              {fieldErrors.password ? (
                <p className={styles.fieldError} id="login-password-error">
                  {fieldErrors.password}
                </p>
              ) : null}
            </div>

            <div className={styles.field}>
              <div className={styles.fieldHeader}>
                <label className={styles.label} htmlFor="login-captcha">
                  验证码
                </label>
                <span className={styles.fieldHint}>点击图片刷新</span>
              </div>
              <div className={styles.captchaRow}>
                <div className={styles.inputSurface}>
                  <input
                    ref={captchaInputRef}
                    className={styles.nativeInput}
                    id="login-captcha"
                    name="captcha"
                    value={captcha}
                    onChange={(event) => setCaptcha(event.target.value)}
                  onKeyDown={handleCaptchaKeyDown}
                    placeholder="输入图中字符"
                    autoComplete="off"
                    autoCapitalize="off"
                    autoCorrect="off"
                    enterKeyHint="done"
                  disabled={authBusy}
                    aria-invalid={Boolean(fieldErrors.captcha)}
                    aria-describedby={
                      fieldErrors.captcha ? "login-captcha-error" : undefined
                    }
                  />
                </div>
                <button
                  type="button"
                  className={styles.captchaPreview}
                  aria-label={captchaButtonLabel}
                  aria-busy={isPreparing}
                  aria-live="polite"
                  disabled={isBusy}
                  onClick={() => {
                    clearSessionExpiredNotice();
                    void refreshCaptcha();
                  }}
                >
                  {isPreparing ? (
                    <span className={styles.captchaState}>
                      <SpinLoading color="primary" />
                      <span>加载中</span>
                    </span>
                  ) : captchaImage ? (
                    <img
                      className={styles.captchaImage}
                      src={captchaImage}
                      alt="登录验证码"
                    />
                  ) : (
                    <span className={styles.captchaUnavailable}>点击重试</span>
                  )}
                </button>
              </div>
              {fieldErrors.captcha ? (
                <p className={styles.fieldError} id="login-captcha-error">
                  {fieldErrors.captcha}
                </p>
              ) : null}
            </div>

            <div className={styles.feedback} aria-live="polite" aria-atomic="true">
              {demoError ? (
                <div
                  className={`${styles.errorBanner} ${styles.errorBannerNoAction}`}
                  role="alert"
                >
                  <span className={styles.errorMark} aria-hidden="true">
                    !
                  </span>
                  <p>{demoError}</p>
                </div>
              ) : null}
              {submitErrorMessage ? (
                <div
                  className={`${styles.errorBanner} ${styles.errorBannerNoAction}`}
                  role="alert"
                >
                  <span className={styles.errorMark} aria-hidden="true">
                    !
                  </span>
                  <p>{submitErrorMessage}</p>
                </div>
              ) : null}
              {status === "error" ? (
                <div className={styles.errorBanner} role="alert">
                  <span className={styles.errorMark} aria-hidden="true">
                    !
                  </span>
                  <p>{errorMessage}</p>
                  <button
                    className={styles.retryButton}
                    type="button"
                    onClick={() => {
                      void retry();
                    }}
                  >
                    重试加载
                  </button>
                </div>
              ) : null}
              {!submitErrorMessage && status !== "error" ? (
                <span className={styles.srOnly} role="status">
                  {statusText}
                </span>
              ) : null}
            </div>

            <Button
              block
              color="primary"
              size="large"
              className={styles.submitButton}
              type="submit"
              loading={submitting}
              loadingText="登录中..."
              disabled={!isReady || demoSubmitting}
            >
              登录并获取课程
            </Button>

            <div className={styles.demoSection}>
              <button
                className={styles.demoAction}
                type="button"
                disabled={authBusy}
                aria-busy={demoSubmitting}
                onClick={() => {
                  void handleDemoLogin();
                }}
              >
                {demoSubmitting ? "正在进入演示模式..." : "使用演示账号"}
              </button>
              <p className={styles.demoHint}>无需教务账号，可体验完整评教流程</p>
            </div>

            <button
              className={styles.secondaryAction}
              type="button"
              disabled={isBusy}
              onClick={() => {
                clearSessionExpiredNotice();
                void recreateSession();
              }}
            >
              重新开始登录
            </button>
          </form>
        </section>

        <footer className={styles.officialNote}>
          <p>本工具直接连接学校教务系统。提交评教前请核对评分，最终结果以教务系统为准。</p>
        </footer>
      </div>
    </main>
  );
}
