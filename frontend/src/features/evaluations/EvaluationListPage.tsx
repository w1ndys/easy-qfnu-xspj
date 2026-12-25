import { useCallback, useEffect, useRef, useState } from "react";
import { PullToRefresh, SpinLoading } from "antd-mobile";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { isAuthExpiredError, logout } from "../../api/auth";
import {
  clearAuthToken,
  getAuthToken,
  isDemoMode,
} from "../../api/authToken";
import {
  listEvaluations,
  type EvaluationSummary,
} from "../../api/evaluations";
import { SESSION_EXPIRED_NOTICE } from "../../app/routeState";
import styles from "./EvaluationListPage.module.css";

function displayStatus(status: string | null | undefined): string {
  if (typeof status === "string" && status.trim() !== "") {
    return status;
  }
  return "未评";
}

function formatScore(score: number): string {
  return String(Math.round((score + Number.EPSILON) * 100) / 100);
}

export function EvaluationListPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const routeState = location.state as { submitNotice?: string } | null;
  const [submitNotice, setSubmitNotice] = useState(
    routeState?.submitNotice ?? "",
  );
  const [courses, setCourses] = useState<EvaluationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  const requestInFlight = useRef(false);
  const requestGeneration = useRef(0);
  const pullRefreshResult = useRef<"success" | "failure">("success");

  useEffect(() => {
    if (routeState?.submitNotice) {
      setSubmitNotice(routeState.submitNotice);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, navigate, routeState?.submitNotice]);

  useEffect(() => {
    return () => {
      requestGeneration.current += 1;
      requestInFlight.current = false;
    };
  }, []);

  const loadCourses = useCallback(async (): Promise<boolean> => {
    if (requestInFlight.current) {
      return false;
    }

    if (getAuthToken() === "") {
      navigate("/login", { replace: true });
      return false;
    }

    requestInFlight.current = true;
    requestGeneration.current += 1;
    const generation = requestGeneration.current;
    setLoading(true);
    setErrorMessage("");
    try {
      const data = await listEvaluations();
      if (generation !== requestGeneration.current) {
        return false;
      }
      setCourses(data);
      setHasLoaded(true);
      return true;
    } catch (error) {
      if (generation !== requestGeneration.current) {
        return false;
      }
      if (isAuthExpiredError(error)) {
        clearAuthToken();
        navigate("/login", {
          replace: true,
          state: { notice: SESSION_EXPIRED_NOTICE },
        });
        return false;
      }
      setErrorMessage(
        error instanceof Error ? error.message : "加载课程列表失败，请稍后重试",
      );
      return false;
    } finally {
      if (generation === requestGeneration.current) {
        requestInFlight.current = false;
        setLoading(false);
      }
    }
  }, [navigate]);

  async function handleLogout() {
    if (loggingOut) {
      return;
    }

    setLoggingOut(true);
    try {
      await logout();
    } catch {
      // api/auth.logout 已在 finally 中清理本地 token，页面仍需回到登录页。
    } finally {
      clearAuthToken();
      setLoggingOut(false);
      navigate("/login", { replace: true });
    }
  }

  async function handlePullRefresh() {
    if (requestInFlight.current) {
      return;
    }
    const succeeded = await loadCourses();
    pullRefreshResult.current = succeeded ? "success" : "failure";
  }

  function renderPullRefreshText(
    status: "pulling" | "canRelease" | "refreshing" | "complete",
  ): string {
    if (status === "pulling") {
      return "下拉刷新课程";
    }
    if (status === "canRelease") {
      return "释放立即刷新";
    }
    if (status === "refreshing") {
      return "正在刷新课程...";
    }
    return pullRefreshResult.current === "success"
      ? "刷新完成"
      : "刷新失败，请查看页面提示";
  }

  useEffect(() => {
    void loadCourses();
  }, [loadCourses]);

  const hasCourses = courses.length > 0;
  const showNoCoursesLoading = loading && !hasCourses;
  const showInlineError = Boolean(errorMessage) && hasCourses;
  const showErrorState = Boolean(errorMessage) && !hasCourses;
  const showEmptyState = hasLoaded && !loading && !errorMessage && !hasCourses;
  const refreshButtonLabel = loading
    ? hasLoaded
      ? "正在刷新课程列表"
      : "正在加载课程列表"
    : "刷新课程列表";

  return (
    <main className={styles.page} aria-busy={loading}>
      <PullToRefresh
        onRefresh={handlePullRefresh}
        disabled={loading || loggingOut}
        completeDelay={400}
        renderText={renderPullRefreshText}
      >
        <div className={styles.shell}>
        <header className={styles.brandBar}>
          <div className={styles.brandIdentity}>
            <span className={styles.brandName}>曲奇评教助手</span>
            {isDemoMode() ? (
              <span className={styles.demoMode}>演示模式</span>
            ) : null}
          </div>
          <button
            className={styles.logoutButton}
            type="button"
            disabled={loggingOut}
            aria-busy={loggingOut}
            onClick={() => {
              void handleLogout();
            }}
          >
            {loggingOut ? "退出中..." : "退出登录"}
          </button>
        </header>

        <div className={styles.titleRow}>
          <h1 className={styles.pageTitle}>评教课程</h1>
          <button
            className={styles.refreshButton}
            type="button"
            disabled={loading}
            aria-label={refreshButtonLabel}
            onClick={() => {
              void loadCourses();
            }}
          >
            {loading ? (hasLoaded ? "刷新中..." : "加载中...") : "刷新"}
          </button>
        </div>

        {submitNotice ? (
          <div className={styles.submitNotice} role="status">
            <p>{submitNotice}</p>
            <button
              className={styles.retryButton}
              type="button"
              onClick={() => {
                setSubmitNotice("");
              }}
            >
              关闭
            </button>
          </div>
        ) : null}

        {showNoCoursesLoading ? (
          <div className={styles.stateBox} role="status" aria-live="polite">
            <SpinLoading color="primary" />
            <p>{hasLoaded ? "正在刷新课程列表..." : "正在加载课程..."}</p>
          </div>
        ) : null}

        {showErrorState ? (
          <div className={styles.stateBox}>
            <p className={styles.errorText} role="alert">
              {errorMessage}
            </p>
            <button
              className={styles.retryButton}
              type="button"
              disabled={loading}
              onClick={() => {
                void loadCourses();
              }}
            >
              重试
            </button>
          </div>
        ) : null}

        {hasCourses ? (
          <>
            {showInlineError ? (
              <div className={styles.inlineError} role="alert">
                <p>{errorMessage}</p>
                <button
                  className={styles.retryButton}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    void loadCourses();
                  }}
                >
                  重试
                </button>
              </div>
            ) : null}
            {loading ? (
              <span className={styles.srOnly} role="status" aria-live="polite">
                正在刷新课程列表
              </span>
            ) : null}
            <ul className={styles.courseList} aria-label="评教课程列表">
              {courses.map((course) => (
                <li className={styles.courseItem} key={course.id}>
                  <Link
                    className={styles.courseLink}
                    to={`/evaluations/${encodeURIComponent(course.id)}`}
                  >
                    <div className={styles.courseText}>
                      <h2 className={styles.courseName}>{course.course_name}</h2>
                      <p className={styles.teacherName}>
                        授课教师：{course.teacher_name}
                      </p>
                    </div>
                    <div className={styles.statusGroup}>
                      {course.evaluated_score !== null &&
                      course.evaluated_score !== undefined ? (
                        <span className={styles.scoreTag}>
                          {formatScore(course.evaluated_score)} 分
                        </span>
                      ) : null}
                      <span className={styles.statusTag}>
                        {displayStatus(course.status)}
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        {showEmptyState ? (
          <div className={styles.stateBox}>
            <p>暂无评教课程</p>
          </div>
        ) : null}
        </div>
      </PullToRefresh>
    </main>
  );
}
