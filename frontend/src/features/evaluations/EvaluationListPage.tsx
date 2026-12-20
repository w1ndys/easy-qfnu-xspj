import { useCallback, useEffect, useRef, useState } from "react";
import { SpinLoading } from "antd-mobile";
import { Link, useNavigate } from "react-router-dom";
import { isAuthExpiredError, logout } from "../../api/auth";
import { clearAuthToken, getAuthToken } from "../../api/authToken";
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

export function EvaluationListPage() {
  const navigate = useNavigate();
  const [courses, setCourses] = useState<EvaluationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  const requestInFlight = useRef(false);
  const requestGeneration = useRef(0);

  useEffect(() => {
    return () => {
      requestGeneration.current += 1;
      requestInFlight.current = false;
    };
  }, []);

  const loadCourses = useCallback(async () => {
    if (requestInFlight.current) {
      return;
    }

    if (getAuthToken() === "") {
      navigate("/login", { replace: true });
      return;
    }

    requestInFlight.current = true;
    requestGeneration.current += 1;
    const generation = requestGeneration.current;
    setLoading(true);
    setErrorMessage("");
    try {
      const data = await listEvaluations();
      if (generation !== requestGeneration.current) {
        return;
      }
      setCourses(data);
      setHasLoaded(true);
    } catch (error) {
      if (generation !== requestGeneration.current) {
        return;
      }
      if (isAuthExpiredError(error)) {
        clearAuthToken();
        navigate("/login", {
          replace: true,
          state: { notice: SESSION_EXPIRED_NOTICE },
        });
        return;
      }
      setErrorMessage(
        error instanceof Error ? error.message : "加载课程列表失败，请稍后重试",
      );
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
      <div className={styles.shell}>
        <header className={styles.brandBar}>
          <span className={styles.brandName}>曲奇评教助手</span>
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
          <div>
            <p className={styles.kicker}>课程列表</p>
            <h1 className={styles.pageTitle}>评教课程</h1>
          </div>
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
                    <span className={styles.statusTag}>
                      {displayStatus(course.status)}
                    </span>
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
    </main>
  );
}
