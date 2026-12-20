import { useCallback, useEffect, useRef, useState } from "react";
import { SpinLoading } from "antd-mobile";
import { Link, useNavigate, useParams } from "react-router-dom";
import { isAuthExpiredError } from "../../api/auth";
import { clearAuthToken, getAuthToken } from "../../api/authToken";
import {
  getEvaluationDetail,
  type EvaluationDetail,
  type EvaluationIndicator,
} from "../../api/evaluations";
import { SESSION_EXPIRED_NOTICE } from "../../app/routeState";
import styles from "./EvaluationDetailPage.module.css";

function roundScore(score: number): number {
  return Math.round((score + Number.EPSILON) * 100) / 100;
}

function formatScore(score: number): string {
  return String(roundScore(score));
}

function normalizeSelections(
  indicators: EvaluationIndicator[],
  selections: Record<string, string>,
): Record<string, string> {
  const normalized: Record<string, string> = {};

  for (const indicator of indicators) {
    const selected = selections[indicator.id];
    if (indicator.options.some((option) => option.option_id === selected)) {
      normalized[indicator.id] = selected;
    }
  }

  return normalized;
}

function calculateTotal(
  indicators: EvaluationIndicator[],
  selections: Record<string, string>,
): number {
  let total = 0;

  for (const indicator of indicators) {
    const selected = selections[indicator.id];
    const option = indicator.options.find(
      (candidate) => candidate.option_id === selected,
    );
    total += option?.score ?? 0;
  }

  return roundScore(total);
}

export function EvaluationDetailPage() {
  const navigate = useNavigate();
  const { courseId } = useParams<{ courseId: string }>();
  const [detail, setDetail] = useState<EvaluationDetail | null>(null);
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [totalScore, setTotalScore] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const requestInFlight = useRef(false);
  const requestGeneration = useRef(0);

  const loadDetail = useCallback(async () => {
    if (requestInFlight.current) {
      return;
    }

    if (getAuthToken() === "") {
      navigate("/login", { replace: true });
      return;
    }

    if (!courseId) {
      navigate("/evaluations", { replace: true });
      return;
    }

    requestInFlight.current = true;
    requestGeneration.current += 1;
    const generation = requestGeneration.current;
    setDetail(null);
    setSelections({});
    setTotalScore(0);
    setLoading(true);
    setErrorMessage("");

    try {
      const data = await getEvaluationDetail(courseId);
      if (generation !== requestGeneration.current) {
        return;
      }
      const normalized = normalizeSelections(data.indicators, data.selections);
      setDetail(data);
      setSelections(normalized);
      setTotalScore(calculateTotal(data.indicators, normalized));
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
        error instanceof Error ? error.message : "加载评教详情失败，请稍后重试",
      );
    } finally {
      if (generation === requestGeneration.current) {
        requestInFlight.current = false;
        setLoading(false);
      }
    }
  }, [courseId, navigate]);

  useEffect(() => {
    void loadDetail();
    return () => {
      requestGeneration.current += 1;
      requestInFlight.current = false;
    };
  }, [loadDetail]);

  function handleOptionChange(indicatorId: string, optionId: string) {
    if (!detail) {
      return;
    }

    const nextSelections = {
      ...selections,
      [indicatorId]: optionId,
    };
    setSelections(nextSelections);
    setTotalScore(calculateTotal(detail.indicators, nextSelections));
  }

  return (
    <main className={styles.page} aria-busy={loading}>
      <div className={styles.shell}>
        <header className={styles.brandBar}>
          <span className={styles.brandName}>曲奇评教助手</span>
          <Link className={styles.backLink} to="/evaluations">
            返回课程列表
          </Link>
        </header>

        {loading ? (
          <div className={styles.stateBox} role="status" aria-live="polite">
            <SpinLoading color="primary" />
            <p>正在加载评教详情...</p>
          </div>
        ) : null}

        {!loading && errorMessage ? (
          <div className={styles.stateBox}>
            <p className={styles.errorText} role="alert">
              {errorMessage}
            </p>
            <button
              className={styles.retryButton}
              type="button"
              onClick={() => {
                void loadDetail();
              }}
            >
              重试
            </button>
          </div>
        ) : null}

        {!loading && detail ? (
          <>
            <header className={styles.detailHeader}>
              <p className={styles.kicker}>评教详情</p>
              <h1 className={styles.courseTitle}>{detail.course_name}</h1>
              <p className={styles.teacherName}>
                授课教师：{detail.teacher_name}
              </p>
            </header>

            <section className={styles.scoreSummary} aria-label="当前总分">
              <span className={styles.scoreLabel}>当前总分</span>
              <output className={styles.scoreValue}>
                {formatScore(totalScore)}
                <span className={styles.scoreUnit}> 分</span>
              </output>
            </section>

            <div className={styles.indicatorList}>
              {detail.indicators.map((indicator, index) => (
                <fieldset className={styles.indicator} key={indicator.id}>
                  <legend className={styles.indicatorTitle}>
                    {index + 1}. {indicator.title}
                  </legend>
                  <div className={styles.optionList}>
                    {indicator.options.map((option) => (
                      <label className={styles.optionRow} key={option.option_id}>
                        <input
                          className={styles.optionInput}
                          type="radio"
                          name={`indicator-${indicator.id}`}
                          value={option.option_id}
                          checked={
                            selections[indicator.id] === option.option_id
                          }
                          onChange={() => {
                            handleOptionChange(
                              indicator.id,
                              option.option_id,
                            );
                          }}
                        />
                        <span className={styles.optionLabel}>
                          {option.label}
                        </span>
                        <span className={styles.optionScore}>
                          {formatScore(option.score)} 分
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
          </>
        ) : null}
      </div>
    </main>
  );
}
