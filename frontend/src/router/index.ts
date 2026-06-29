import { createRouter, createWebHistory } from "vue-router";
import LoginView from "../views/LoginView.vue";
import EvaluationListView from "../views/EvaluationListView.vue";
import EvaluationDetailView from "../views/EvaluationDetailView.vue";

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", redirect: "/login" },
    { path: "/login", component: LoginView },
    { path: "/evaluations", component: EvaluationListView },
    { path: "/evaluations/:id", component: EvaluationDetailView },
  ],
});

export default router;
