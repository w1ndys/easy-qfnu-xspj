<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { showConfirmDialog, showFailToast, showLoadingToast, showSuccessToast } from "vant";
import {
  buildPreset,
  clearSessionId,
  getEvaluationDetail,
  getSessionId,
  isSessionExpiredError,
  submitEvaluation,
  type EvaluationDetail,
} from "../services/api";

const route = useRoute();
const router = useRouter();
const detail = ref<EvaluationDetail | null>(null);
const selections = ref<Record<string, string>>({});
const loading = ref(false);
const submitting = ref(false);

const sessionId = computed(() => getSessionId());
const courseId = computed(() => String(route.params.id));
const selectedTotal = computed(() => {
  if (!detail.value) return 0;
  return detail.value.indicators.reduce((sum, indicator) => {
    const selected = selections.value[indicator.id];
    const option = indicator.options.find((item) => item.option_id === selected);
    return sum + (option?.score || 0);
  }, 0);
});

const selectedOptionSummaries = computed(() => {
  if (!detail.value) return [];
  return detail.value.indicators.map((indicator, index) => {
    const selected = selections.value[indicator.id];
    const option = indicator.options.find((item) => item.option_id === selected);
    return {
      index: index + 1,
      title: indicator.title,
      label: option?.label || "未选择",
      score: option?.score ?? 0,
    };
  });
});

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function loadDetail() {
  if (!sessionId.value) {
    router.replace("/login");
    return;
  }
  const toast = showLoadingToast({ message: "加载详情...", forbidClick: true, duration: 0 });
  try {
    loading.value = true;
    detail.value = await getEvaluationDetail(sessionId.value, courseId.value);
    selections.value = { ...detail.value.selections };
  } catch (error) {
    if (isSessionExpiredError(error)) {
      clearSessionId();
      showFailToast("会话已过期，请重新登录");
      router.replace("/login");
      return;
    }
    showFailToast((error as Error).message);
  } finally {
    loading.value = false;
    toast.close();
  }
}

async function applyPreset(targetScore: number) {
  // 100 分强提醒
  if (targetScore === 100) {
    try {
      await showConfirmDialog({
        title: "⚠️ 重要提醒",
        message:
          "注意：技术上能够实现满分提交，但因系统要求不能提交相同选项，不建议选择100分。确定要继续吗？",
        confirmButtonText: "我已知晓，继续",
        cancelButtonText: "取消",
      });
    } catch {
      return; // 用户取消
    }
  }

  try {
    const preset = await buildPreset(sessionId.value, courseId.value, targetScore);
    selections.value = preset.selections;
    showSuccessToast(`已选择 ${preset.total_score} 分组合`);
  } catch (error) {
    if (isSessionExpiredError(error)) {
      clearSessionId();
      showFailToast("会话已过期，请重新登录");
      router.replace("/login");
      return;
    }
    showFailToast((error as Error).message);
  }
}

async function confirmSubmit() {
  if (!detail.value) return;
  const summaryHtml = selectedOptionSummaries.value
    .map(
      (item) =>
        `<li><strong>${item.index}. ${escapeHtml(item.title)}</strong><span>${escapeHtml(item.label)}（${item.score} 分）</span></li>`,
    )
    .join("");
  await showConfirmDialog({
    title: "确认提交",
    message: `
      <div class="submit-summary-dialog">
        <p><strong>课程：</strong>${escapeHtml(detail.value.course_name)}</p>
        <p><strong>教师：</strong>${escapeHtml(detail.value.teacher_name)}</p>
        <p><strong>总分：</strong>${selectedTotal.value.toFixed(2)}</p>
        <ol>${summaryHtml}</ol>
      </div>
    `,
    allowHtml: true,
  });
  const toast = showLoadingToast({ message: "提交中...", forbidClick: true, duration: 0 });
  try {
    submitting.value = true;
    const result = await submitEvaluation(sessionId.value, courseId.value, selections.value);
    if (result.ok) {
      showSuccessToast(result.message || "提交成功");
      router.replace({ path: "/evaluations", query: { refreshedAt: String(Date.now()) } });
    } else {
      showFailToast(result.message || "提交结果异常");
    }
  } catch (error) {
    if (isSessionExpiredError(error)) {
      clearSessionId();
      showFailToast("会话已过期，请重新登录");
      router.replace("/login");
      return;
    }
    showFailToast((error as Error).message);
  } finally {
    submitting.value = false;
    toast.close();
  }
}

onMounted(loadDetail);
</script>

<template>
  <main class="page detail-page">
    <van-nav-bar title="评教详情" left-text="返回" left-arrow @click-left="router.back()" />

    <template v-if="detail">
      <section class="detail-head">
        <span class="eyebrow">{{ detail.teacher_name }}</span>
        <h1>{{ detail.course_name }}</h1>
        <p>当前选择总分</p>
        <strong>{{ selectedTotal.toFixed(2) }}</strong>
      </section>

      <van-sticky :offset-top="0">
        <div class="preset-bar">
          <van-button round size="small" type="primary" @click="applyPreset(100)">100分</van-button>
          <van-button round size="small" type="primary" plain @click="applyPreset(98)">98分</van-button>
          <van-button round size="small" type="primary" plain @click="applyPreset(89)">89分</van-button>
          <van-button round size="small" type="primary" plain @click="applyPreset(80)">80分</van-button>
        </div>
      </van-sticky>

      <section class="indicator-list">
        <van-cell-group
          v-for="(indicator, index) in detail.indicators"
          :key="indicator.id"
          inset
          class="indicator-card"
        >
          <van-cell :title="`${index + 1}. ${indicator.title}`" />
          <van-radio-group v-model="selections[indicator.id]">
            <van-cell
              v-for="option in indicator.options"
              :key="option.option_id"
              clickable
              :title="option.label"
              :label="`${option.score} 分`"
              @click="selections[indicator.id] = option.option_id"
            >
              <template #right-icon>
                <van-radio :name="option.option_id" />
              </template>
            </van-cell>
          </van-radio-group>
        </van-cell-group>
      </section>

      <van-submit-bar
        :price="Math.round(selectedTotal * 100)"
        button-text="查看并确认提交"
        suffix-label="分"
        :loading="submitting"
        @submit="confirmSubmit"
      />
    </template>

    <van-empty v-else-if="!loading" description="未加载到评教详情" />
  </main>
</template>
