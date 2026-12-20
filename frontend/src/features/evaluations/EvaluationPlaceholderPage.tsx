import { Navigate, useLocation, useNavigate } from "react-router-dom";
import styles from "./EvaluationPlaceholderPage.module.css";

interface LoginNavigationState {
  loginSucceeded?: boolean;
}

export function EvaluationPlaceholderPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationState = location.state as LoginNavigationState | null;

  if (navigationState?.loginSucceeded !== true) {
    return <Navigate to="/login" replace />;
  }

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <span className={styles.brandName}>曲奇评教助手</span>

        <section className={styles.result} aria-labelledby="evaluation-placeholder-title">
          <span className={styles.statusMark} aria-hidden="true">
            ✓
          </span>
          <h1 id="evaluation-placeholder-title">登录成功</h1>
          <p>课程列表将在下一阶段接入，本阶段用于验收登录和会话恢复流程。</p>
          <button
            className={styles.backButton}
            type="button"
            onClick={() => {
              navigate("/login", { replace: true });
            }}
          >
            返回登录
          </button>
        </section>
      </div>
    </main>
  );
}
