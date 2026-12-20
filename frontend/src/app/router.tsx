import { Navigate, Route, Routes } from "react-router-dom";
import { EvaluationPlaceholderPage } from "../features/evaluations/EvaluationPlaceholderPage";
import { LoginPage } from "../features/login/LoginPage";

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/evaluations" element={<EvaluationPlaceholderPage />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
