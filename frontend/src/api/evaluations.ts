import { authorizedRequest } from "./http";

export interface EvaluationSummary {
  id: string;
  course_name: string;
  teacher_name: string;
  status?: string | null;
}

export async function listEvaluations(): Promise<EvaluationSummary[]> {
  return authorizedRequest<EvaluationSummary[]>("/api/evaluations");
}
