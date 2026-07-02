<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { showFailToast, showLoadingToast, showSuccessToast } from "vant";
import { clearSessionId, createSession, ensureSession, fetchCaptcha, isSessionExpiredError, login } from "../services/api";

const router = useRouter();
const sessionId = ref("");
const account = ref("");
const password = ref("");
const captcha = ref("");
const captchaImage = ref("");
const loading = ref(false);

async function loadCaptcha(forceNewSession = false) {
  try {
    loading.value = true;
    if (forceNewSession) {
      sessionId.value = await createSession();
    } else {
      sessionId.value = await ensureSession();
    }
    const data = await fetchCaptcha(sessionId.value);
    captchaImage.value = data.image_base64;
    captcha.value = "";
  } catch (error) {
    // 会话过期自动重建
    if (isSessionExpiredError(error)) {
      clearSessionId();
      return loadCaptcha(true);
    }
    showFailToast((error as Error).message);
  } finally {
    loading.value = false;
  }
}

async function submitLogin() {
  if (!account.value || !password.value || !captcha.value) {
    showFailToast("请填写账号、密码和验证码");
    return;
  }
  const toast = showLoadingToast({ message: "登录中...", forbidClick: true, duration: 0 });
  try {
    await login(sessionId.value, account.value, password.value, captcha.value);
    showSuccessToast("登录成功");
    router.replace("/evaluations");
  } catch (error) {
    showFailToast((error as Error).message);
    await loadCaptcha(false);
  } finally {
    toast.close();
  }
}

onMounted(() => loadCaptcha());
</script>

<template>
  <main class="page login-page">
    <van-notice-bar
      class="top-notice"
      mode="closeable"
      color="#8b5a2b"
      background="#fff1dc"
      text="微信公众号【曲奇味卷卷】提供技术支持；本服务为临时环境，一段时间后会自动休眠，请及时使用。"
    />

    <section class="hero-card">
      <div class="brand-mark">曲奇</div>
      <h1>移动评教助手</h1>
      <p>验证码由后端会话获取，请按图片内容手动输入。</p>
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

    <van-form class="form-card" @submit="submitLogin">
      <van-cell-group inset>
        <van-field v-model="account" label="账号" placeholder="请输入教务账号" clearable />
        <van-field
          v-model="password"
          label="密码"
          type="password"
          placeholder="请输入教务密码"
          clearable
        />
        <van-field v-model="captcha" label="验证码" placeholder="请输入验证码" clearable>
          <template #button>
            <button class="captcha-button" type="button" @click="loadCaptcha(false)">
              <img v-if="captchaImage" :src="captchaImage" alt="验证码" />
              <span v-else>刷新</span>
            </button>
          </template>
        </van-field>
      </van-cell-group>

      <div class="action-area">
        <van-button round block type="primary" native-type="submit" :loading="loading">
          登录并获取课程
        </van-button>
        <van-button round block plain type="primary" @click="loadCaptcha(true)">
          重新创建会话
        </van-button>
      </div>
    </van-form>
  </main>
</template>
