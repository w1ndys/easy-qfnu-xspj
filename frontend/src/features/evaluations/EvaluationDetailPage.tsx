import { useCallback, useEffect, useRef, useState } from "react";
import { SpinLoading } from "antd-mobile";
import { useNavigate, useParams } from "react-router-dom";
import { isAuthExpiredError } from "../../api/auth";
import {
  clearAuthToken,
  getAuthToken,
  isDemoMode,
} from "../../api/authToken";
import {
  applyEvaluationPreset,
  getEvaluationDetail,
  submitEvaluation,
  type EvaluationDetail,
  type EvaluationIndicator,
} from "../../api/evaluations";
import { SESSION_EXPIRED_NOTICE } from "../../app/routeState";
import { EvaluationConfirmDialog } from "./EvaluationConfirmDialog";
import styles from "./EvaluationDetailPage.module.css";

const PRESET_SCORES = [
  100, 98, 90, 89, 80, 70, 60, 50, 40,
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

interface SubmissionSummaryItem {
  indicatorId: string;
  indicatorTitle: string;
  optionLabel: string;
  score: number;
}

interface SubmissionSummary {
  complete: boolean;
  items: SubmissionSummaryItem[];
}

function buildSubmissionSummary(
  indicators: EvaluationIndicator[],
  selections: Record<string, string>,
): SubmissionSummary {
  let complete = true;
  const items = indicators.map((indicator) => {
    const selected = selections[indicator.id];
    const option = indicator.options.find(
      (candidate) => candidate.option_id === selected,
    );
    if (!option) {
      complete = false;
      return {
        indicatorId: indicator.id,
        indicatorTitle: indicator.title,
        optionLabel: "未选择",
        score: 0,
      };
    }
    return {
      indicatorId: indicator.id,
      indicatorTitle: indicator.title,
      optionLabel: option.label,
      score: option.score,
    };
  });

  return { complete, items };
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
  const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
  const [submitValidationError, setSubmitValidationError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const requestInFlight = useRef(false);
  const requestGeneration = useRef(0);
  const presetInteractionInFlight = useRef(false);
  const submissionInFlight = useRef(false);
  const backgroundLocked =
    confirming100 ||
    submitDialogOpen ||
    presetTarget !== null ||
    submitting;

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
    setSubmitDialogOpen(false);
    setSubmitValidationError("");
    setSubmitting(false);
    setSubmitError("");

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
      submissionInFlight.current = false;
    };
  }, [loadDetail]);

  function handleOptionChange(indicatorId: string, optionId: string) {
    if (
      !detail ||
      presetInteractionInFlight.current ||
      confirming100 ||
      submitDialogOpen
    ) {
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
    setSubmitValidationError("");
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
      setSubmitValidationError("");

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
      confirming100 ||
      submitDialogOpen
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

  function handleOpenSubmit() {
    if (
      !detail ||
      backgroundLocked ||
      presetInteractionInFlight.current
    ) {
      return;
    }

    const summary = buildSubmissionSummary(detail.indicators, selections);
    if (!summary.complete) {
      setSubmitValidationError("请先完成全部评价指标");
      return;
    }

    setSubmitValidationError("");
    setSubmitDialogOpen(true);
  }

  async function handleConfirmSubmit() {
    if (
      !detail ||
      !courseId ||
      submissionInFlight.current ||
      presetInteractionInFlight.current
    ) {
      return;
    }

    const generation = requestGeneration.current;
    submissionInFlight.current = true;
    setSubmitting(true);
    setSubmitError("");

    try {
      const result = await submitEvaluation(courseId, selections);
      if (generation !== requestGeneration.current) {
        return;
      }
      if (result.ok) {
        navigate("/evaluations", { replace: true });
        return;
      }
      setSubmitError(result.message || "提交未成功，请稍后重试");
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
      setSubmitError(
        error instanceof Error ? error.message : "提交失败，请稍后重试",
      );
    } finally {
      submissionInFlight.current = false;
      if (generation === requestGeneration.current) {
        setSubmitting(false);
      }
    }
  }

  const submissionSummary =
    detail === null
      ? null
      : buildSubmissionSummary(detail.indicators, selections);

  return (
    <main className={styles.page} aria-busy={loading}>
      <div className={styles.shell}>
        <header className={styles.brandBar}>
          <div className={styles.brandIdentity}>
            <span className={styles.brandName}>曲奇评教助手</span>
            {isDemoMode() ? (
              <span className={styles.demoMode}>演示模式</span>
            ) : null}
          </div>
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
                    disabled={backgroundLocked}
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
                          disabled={backgroundLocked}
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

            {submitValidationError ? (
              <p className={styles.submitValidationError} role="alert">
                {submitValidationError}
              </p>
            ) : null}
          </>
        ) : null}
      </div>

      {!loading && detail ? (
        <section
          className={styles.bottomBar}
          aria-label="当前总分与提交操作"
          aria-busy={submitting}
        >
          <div className={styles.bottomBarInner}>
            <div className={styles.bottomTotal}>
              <span className={styles.bottomTotalLabel}>当前总分</span>
              <output className={styles.bottomTotalValue}>
                {formatScore(totalScore)}
                <span className={styles.bottomTotalUnit}> 分</span>
              </output>
            </div>
            <button
              className={styles.submitButton}
              type="button"
              disabled={backgroundLocked}
              onClick={handleOpenSubmit}
            >
              提交评教
            </button>
          </div>
        </section>
      ) : null}

      <EvaluationConfirmDialog
        open={confirming100}
        title="应用 100 分预设？"
        description="满分组合可能不符合教务系统的提交限制，后续提交可能失败。确定继续应用吗？"
        cancelLabel="取消"
        confirmLabel="继续"
        onCancel={cancel100Preset}
        onConfirm={confirm100Preset}
      />

      <EvaluationConfirmDialog
        open={submitDialogOpen && detail !== null && submissionSummary !== null}
        title="确认提交"
        cancelLabel="取消"
        confirmLabel={submitError ? "重试提交" : "确认提交"}
        busy={submitting}
        busyMessage="正在提交评教..."
        errorMessage={submitError}
        onCancel={() => {
          if (submitting) {
            return;
          }
          setSubmitError("");
          setSubmitDialogOpen(false);
        }}
        onConfirm={() => {
          void handleConfirmSubmit();
        }}
      >
        {detail && submissionSummary ? (
          <div className={styles.submissionSummary}>
            <dl className={styles.summaryMeta}>
              <div>
                <dt>课程</dt>
                <dd>{detail.course_name}</dd>
              </div>
              <div>
                <dt>教师</dt>
                <dd>{detail.teacher_name}</dd>
              </div>
              <div>
                <dt>总分</dt>
                <dd>{formatScore(totalScore)} 分</dd>
              </div>
            </dl>
            <ol className={styles.summaryList} aria-label="提交评价摘要">
              {submissionSummary.items.map((item, index) => (
                <li className={styles.summaryItem} key={item.indicatorId}>
                  <div className={styles.summaryIndicator}>
                    {index + 1}. {item.indicatorTitle}
                  </div>
                  <div className={styles.summarySelection}>
                    <span>{item.optionLabel}</span>
                    <span>{formatScore(item.score)} 分</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </EvaluationConfirmDialog>
    </main>
  );
}
