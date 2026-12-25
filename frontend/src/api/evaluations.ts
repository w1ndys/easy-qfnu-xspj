import { authorizedRequest } from "./http";

export interface EvaluationSummary {
  id: string;
  course_name: string;
  teacher_name: string;
  status?: string | null;
  evaluated_score?: number | null;
}

export interface EvaluationOption {
  option_id: string;
  label: string;
  score: number;
}

export interface EvaluationIndicator {
  id: string;
  title: string;
  options: EvaluationOption[];
}

export interface EvaluationDetail {
  id: string;
  course_name: string;
  teacher_name: string;
  indicators: EvaluationIndicator[];
  selections: Record<string, string>;
  total_score: number | null;
}

export interface EvaluationPresetResponse {
  selections: Record<string, string>;
  total_score: number;
}

export interface EvaluationSubmitResponse {
  ok: boolean;
  message: string;
}

export async function listEvaluations(): Promise<EvaluationSummary[]> {
  return authorizedRequest<EvaluationSummary[]>("/api/evaluations");
}

export async function getEvaluationDetail(
  courseId: string,
): Promise<EvaluationDetail> {
  return authorizedRequest<EvaluationDetail>(
    `/api/evaluations/${encodeURIComponent(courseId)}`,
  );
}

export async function applyEvaluationPreset(
  courseId: string,
  targetScore: number,
): Promise<EvaluationPresetResponse> {
  return authorizedRequest<EvaluationPresetResponse>(
    `/api/evaluations/${encodeURIComponent(courseId)}/preset`,
    {
      method: "POST",
      body: JSON.stringify({ target_score: targetScore }),
    },
  );
}

export async function submitEvaluation(
  courseId: string,
  selections: Record<string, string>,
): Promise<EvaluationSubmitResponse> {
  return authorizedRequest<EvaluationSubmitResponse>(
    `/api/evaluations/${encodeURIComponent(courseId)}/submit`,
    {
      method: "POST",
      body: JSON.stringify({ selections }),
    },
  );
}
