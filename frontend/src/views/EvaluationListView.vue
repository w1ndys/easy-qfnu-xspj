<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { showFailToast, showLoadingToast } from "vant";
import {
  clearSessionId,
  getSessionId,
  isSessionExpiredError,
  listEvaluations,
  type EvaluationSummary,
} from "../services/api";

const router = useRouter();
const route = useRoute();
const loading = ref(false);
const courses = ref<EvaluationSummary[]>([]);

async function loadCourses() {
  const sessionId = getSessionId();
  if (!sessionId) {
    router.replace("/login");
    return;
  }
  const toast = showLoadingToast({ message: "加载课程...", forbidClick: true, duration: 0 });
  try {
    loading.value = true;
    courses.value = await listEvaluations(sessionId);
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

onMounted(loadCourses);

watch(
  () => route.query.refreshedAt,
  () => {
    if (route.name !== undefined || route.path === "/evaluations") {
      loadCourses();
    }
  },
);

function tagType(status: string | null | undefined) {
  if (!status || status === "未评") return "primary";
  if (status === "已提交") return "success";
  if (status === "已评") return "warning";
  return "primary";
}
</script>

<template>
  <main class="page">
    <van-nav-bar title="评教课程" left-text="重新登录" left-arrow @click-left="router.replace('/login')" />

    <van-notice-bar
      class="top-notice"
      mode="closeable"
      color="#8b5a2b"
      background="#fff1dc"
      text="本页面为临时版本，页面不美观；使用后请再登录教务系统官方页面核对结果。"
    />

    <section class="section-title">
      <h2>老师列表</h2>
      <p>点击课程查看评价指标并提交。</p>
    </section>

    <van-cell-group inset class="reminder-card">
      <van-cell title="技术支持" label="微信公众号【曲奇味卷卷】提供技术支持。" />
      <van-cell title="临时版本" label="本页面为临时版本，页面不美观。" />
      <van-cell title="临时环境" label="本服务仅为临时环境，一段时间后会自动休眠，请及时使用。" />
      <van-cell
        title="官方为准"
        label="本网站仅提供对移动端操作更便捷的服务，后端对接的仍是教务系统官方系统，一切请以教务系统官方为准，强烈建议在使用本服务后再登录教务系统查看是否无误。"
      />
    </van-cell-group>

    <van-pull-refresh v-model="loading" @refresh="loadCourses">
      <div class="course-list">
        <van-card
          v-for="course in courses"
          :key="course.id"
          :title="course.course_name"
          :desc="`授课教师：${course.teacher_name}`"
          :tag="course.status || '未评'"
          @click="router.push(`/evaluations/${course.id}`)"
        >
          <template #footer>
            <van-button size="small" :type="tagType(course.status)" round>
              {{ course.status === '已提交' || course.status === '已评' ? '查看' : '去评教' }}
            </van-button>
          </template>
        </van-card>
        <van-empty v-if="!loading && courses.length === 0" description="暂无评教课程" />
      </div>
    </van-pull-refresh>
  </main>
</template>
