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
    retry,
  } = useLoginFlow();

  useEffect(() => {
    void initialize();
  }, [initialize]);

  const isPreparing = status === "preparing";
  const isReady = status === "ready";
  const statusText = isPreparing ? "正在加载验证码" : isReady ? "验证码已加载" : "验证码加载失败";

  return (
    <main className={styles.page}>
      <div className={styles.backdropGlow} aria-hidden="true" />

      <div className={styles.shell}>
        <header className={styles.brandBar}>
          <div className={styles.brand}>
            <span className={styles.brandMark} aria-hidden="true">
              评
            </span>
            <span className={styles.brandCopy}>
              <strong>曲奇评教</strong>
              <span>QFNU · 一键评教</span>
            </span>
          </div>
          <span className={styles.brandTag}>教务登录</span>
        </header>

        <section className={styles.card} aria-labelledby="login-title">
          <div className={styles.intro}>
            <p className={styles.eyebrow}>COURSE EVALUATION</p>
            <h1 id="login-title">登录教务账号</h1>
            <p>输入教务账号、密码和验证码，开始课程评价</p>
          </div>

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
              <label className={styles.label} htmlFor="login-captcha">
                验证码
              </label>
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
                <div
                  className={styles.captchaPreview}
                  aria-label="登录验证码图片区域"
                  aria-busy={isPreparing}
                  aria-live="polite"
                >
                  {isPreparing ? (
                    <span className={styles.captchaState}>
                      <SpinLoading color="primary" />
                      <span>加载中</span>
                    </span>
                  ) : captchaImage ? (
                    <img className={styles.captchaImage} src={captchaImage} alt="登录验证码" />
                  ) : (
                    <span className={styles.captchaUnavailable}>暂不可用</span>
                  )}
                </div>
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
          </form>
        </section>

        <aside className={styles.officialNote}>
          <span className={styles.noteMark} aria-hidden="true">
            i
          </span>
          <p>本工具直接连接学校教务系统。提交评教前请核对评分，最终结果以教务系统为准。</p>
        </aside>
      </div>
    </main>
  );
}
