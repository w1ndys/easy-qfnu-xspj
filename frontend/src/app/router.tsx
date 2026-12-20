import { Navigate, Route, Routes } from "react-router-dom";
import { EvaluationListPage } from "../features/evaluations/EvaluationListPage";
import { LoginPage } from "../features/login/LoginPage";

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/evaluations" element={<EvaluationListPage />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
