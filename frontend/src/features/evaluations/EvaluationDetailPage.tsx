import { useCallback, useEffect, useRef, useState } from "react";
import { SpinLoading } from "antd-mobile";
import { Link, useNavigate, useParams } from "react-router-dom";
import { isAuthExpiredError } from "../../api/auth";
import { clearAuthToken, getAuthToken } from "../../api/authToken";
import {
  applyEvaluationPreset,
  getEvaluationDetail,
  type EvaluationDetail,
  type EvaluationIndicator,
} from "../../api/evaluations";
import { SESSION_EXPIRED_NOTICE } from "../../app/routeState";
import styles from "./EvaluationDetailPage.module.css";

const PRESET_SCORES = [
  100, 98, 90, 89, 80, 70, 60, 50, 40, 30, 20, 10,
] as const;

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
  const [presetTarget, setPresetTarget] = useState<number | null>(null);
  const [presetError, setPresetError] = useState("");
  const [presetResult, setPresetResult] = useState("");
  const [confirming100, setConfirming100] = useState(false);
  const requestInFlight = useRef(false);
  const requestGeneration = useRef(0);
  const presetInteractionInFlight = useRef(false);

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
    setPresetTarget(null);
    setPresetError("");
    setPresetResult("");
    setConfirming100(false);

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
      presetInteractionInFlight.current = false;
    };
  }, [loadDetail]);

  function handleOptionChange(indicatorId: string, optionId: string) {
    if (!detail || presetInteractionInFlight.current || confirming100) {
      return;
    }

    const nextSelections = {
      ...selections,
      [indicatorId]: optionId,
    };
    setSelections(nextSelections);
    setTotalScore(calculateTotal(detail.indicators, nextSelections));
    setPresetError("");
    setPresetResult("");
  }

  async function applyPreset(targetScore: number) {
    if (!detail || !courseId || presetInteractionInFlight.current) {
      return;
    }

    const generation = requestGeneration.current;
    presetInteractionInFlight.current = true;

    try {
      setPresetTarget(targetScore);
      setPresetError("");
      setPresetResult("");

      try {
        const preset = await applyEvaluationPreset(courseId, targetScore);
        if (generation !== requestGeneration.current) {
          return;
        }
        setSelections(preset.selections);
        setTotalScore(preset.total_score);
        if (roundScore(preset.total_score) === targetScore) {
          setPresetResult(`已应用 ${targetScore} 分预设`);
        } else {
          setPresetResult(
            `目标 ${targetScore} 分，实际 ${formatScore(preset.total_score)} 分`,
          );
        }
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
        setPresetError(
          error instanceof Error ? error.message : "应用分数预设失败，请稍后重试",
        );
      } finally {
        if (generation === requestGeneration.current) {
          setPresetTarget(null);
        }
      }
    } finally {
      if (generation === requestGeneration.current) {
        presetInteractionInFlight.current = false;
      }
    }
  }

  function handlePresetClick(targetScore: number) {
    if (
      !detail ||
      !courseId ||
      presetInteractionInFlight.current ||
      confirming100
    ) {
      return;
    }
    if (targetScore === 100) {
      setConfirming100(true);
      return;
    }
    void applyPreset(targetScore);
  }

  function cancel100Preset() {
    setConfirming100(false);
  }

  function confirm100Preset() {
    setConfirming100(false);
    void applyPreset(100);
  }

  useEffect(() => {
    if (!confirming100) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setConfirming100(false);
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [confirming100]);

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

            <section className={styles.presetSection} aria-label="分数预设">
              <div
                className={styles.presetRow}
                aria-busy={presetTarget !== null}
              >
                {PRESET_SCORES.map((score) => (
                  <button
                    className={styles.presetButton}
                    type="button"
                    key={score}
                    disabled={presetTarget !== null || confirming100}
                    onClick={() => {
                      handlePresetClick(score);
                    }}
                  >
                    {score} 分
                  </button>
                ))}
              </div>
              {presetTarget !== null ? (
                <p
                  className={styles.presetFeedback}
                  role="status"
                  aria-live="polite"
                >
                  正在应用 {presetTarget} 分预设...
                </p>
              ) : null}
              {presetError ? (
                <p className={styles.presetError} role="alert">
                  {presetError}
                </p>
              ) : null}
              {presetTarget === null && presetResult ? (
                <p
                  className={styles.presetFeedback}
                  role="status"
                  aria-live="polite"
                >
                  {presetResult}
                </p>
              ) : null}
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
                          disabled={presetTarget !== null || confirming100}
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

      {confirming100 ? (
        <div className={styles.confirmBackdrop}>
          <div
            className={styles.confirmDialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby="preset-100-confirm-title"
            aria-describedby="preset-100-confirm-description"
          >
            <h2 className={styles.confirmTitle} id="preset-100-confirm-title">
              应用 100 分预设？
            </h2>
            <p
              className={styles.confirmDescription}
              id="preset-100-confirm-description"
            >
              满分组合可能不符合教务系统的提交限制，后续提交可能失败。确定继续应用吗？
            </p>
            <div className={styles.confirmActions}>
              <button
                className={styles.confirmButton}
                type="button"
                autoFocus
                onClick={cancel100Preset}
              >
                取消
              </button>
              <button
                className={`${styles.confirmButton} ${styles.confirmButtonPrimary}`}
                type="button"
                onClick={confirm100Preset}
              >
                继续
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
