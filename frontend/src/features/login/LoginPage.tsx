import { useEffect } from "react";
import { Button, Input, SpinLoading } from "antd-mobile";
import styles from "./LoginPage.module.css";
import { useLoginFlow } from "./useLoginFlow";

export function LoginPage() {
  const {
    account,
    password,
    captcha,
    captchaImage,
    status,
    errorMessage,
    setAccount,
    setPassword,
    setCaptcha,
    initialize,
    refreshCaptcha,
    recreateSession,
    retry,
  } = useLoginFlow();

  useEffect(() => {
    void initialize();
  }, [initialize]);

  const isPreparing = status === "preparing";
  const isReady = status === "ready";
  const isError = status === "error";
  const statusText = isPreparing ? "正在加载验证码" : isReady ? "验证码已加载" : "验证码加载失败";
  const captchaButtonLabel = isPreparing
    ? "正在加载验证码"
    : isError
      ? "重试加载验证码"
      : "刷新验证码";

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
          <form className={styles.form} onSubmit={(event) => event.preventDefault()} noValidate>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="login-account">
                教务账号
              </label>
              <div className={styles.inputSurface}>
                <Input
                  id="login-account"
                  name="account"
                  value={account}
                  onChange={setAccount}
                  placeholder="请输入教务账号"
                  autoComplete="username"
                  enterKeyHint="next"
                />
              </div>
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="login-password">
                密码
              </label>
              <div className={styles.inputSurface}>
                <Input
                  id="login-password"
                  name="password"
                  type="password"
                  value={password}
                  onChange={setPassword}
                  placeholder="请输入教务密码"
                  autoComplete="current-password"
                  enterKeyHint="next"
                />
              </div>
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
                  <Input
                    id="login-captcha"
                    name="captcha"
                    value={captcha}
                    onChange={setCaptcha}
                    placeholder="输入图中字符"
                    autoComplete="off"
                    autoCapitalize="off"
                    autoCorrect="off"
                    enterKeyHint="done"
                  />
                </div>
                <button
                  type="button"
                  className={styles.captchaPreview}
                  aria-label={captchaButtonLabel}
                  aria-busy={isPreparing}
                  aria-live="polite"
                  disabled={isPreparing}
                  onClick={() => {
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
            </div>

            <div className={styles.feedback} aria-live="polite" aria-atomic="true">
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
              ) : (
                <span className={styles.srOnly} role="status">
                  {statusText}
                </span>
              )}
            </div>

            <Button
              block
              color="primary"
              size="large"
              className={styles.submitButton}
              type="button"
              disabled
            >
              登录并获取课程
            </Button>

            <button
              className={styles.secondaryAction}
              type="button"
              disabled={isPreparing}
              onClick={() => {
                void recreateSession();
              }}
            >
              重新创建会话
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
