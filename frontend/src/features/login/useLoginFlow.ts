import { useCallback, useEffect, useRef, useState } from "react";
import { fetchLoginCaptcha, login, startLoginSession } from "../../api/auth";
import { ApiError } from "../../api/http";

export type LoginPreparationStatus = "preparing" | "ready" | "error";

export interface LoginFieldErrors {
  account?: string;
  password?: string;
  captcha?: string;
}

interface PreparedCaptcha {
  loginId: string;
  image: string;
}

function isPendingLoginExpired(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 404);
}

async function loadPendingCaptcha(
  loginId: string,
  forceNew: boolean,
): Promise<PreparedCaptcha> {
  if (!forceNew && loginId !== "") {
    try {
      return {
        loginId,
        image: await fetchLoginCaptcha(loginId),
      };
    } catch (error) {
      if (!isPendingLoginExpired(error)) {
        throw error;
      }
    }
  }

  const created = await startLoginSession();
  return {
    loginId: created.login_id,
    image: created.image_base64,
  };
}

function describePreparationError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 404) {
      return "登录环境初始化失败，请稍后重试";
    }
    return error.message;
  }

  return "登录环境初始化失败，请稍后重试";
}

function validateLoginFields(
  account: string,
  password: string,
  captcha: string,
): LoginFieldErrors {
  const errors: LoginFieldErrors = {};

  if (account.trim() === "") {
    errors.account = "请输入教务账号";
  }
  if (password.trim() === "") {
    errors.password = "请输入密码";
  }
  if (captcha.trim() === "") {
    errors.captcha = "请输入验证码";
  }

  return errors;
}

function describeLoginError(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }

  return "登录失败，请稍后重试";
}

export function useLoginFlow() {
  const [account, setAccount] = useState("");
  const [password, setPassword] = useState("");
  const [captcha, setCaptcha] = useState("");
  const [captchaImage, setCaptchaImage] = useState("");
  const [status, setStatus] = useState<LoginPreparationStatus>("preparing");
  const [errorMessage, setErrorMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitErrorMessage, setSubmitErrorMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});
  const loginIdRef = useRef("");
  const requestInFlight = useRef(false);
  const requestGeneration = useRef(0);

  useEffect(() => {
    return () => {
      requestGeneration.current += 1;
      requestInFlight.current = false;
    };
  }, []);

  const runCaptchaOperation = useCallback(async (forceNewSession: boolean) => {
    if (requestInFlight.current) {
      return;
    }

    requestInFlight.current = true;
    requestGeneration.current += 1;
    const generation = requestGeneration.current;

    setStatus("preparing");
    setErrorMessage("");
    setSubmitErrorMessage("");
    setFieldErrors({});
    setCaptcha("");
    setCaptchaImage("");

    try {
      const prepared = await loadPendingCaptcha(
        loginIdRef.current,
        forceNewSession,
      );
      if (generation !== requestGeneration.current) {
        return;
      }
      loginIdRef.current = prepared.loginId;
      setCaptchaImage(prepared.image);
      setStatus("ready");
    } catch (error) {
      if (generation !== requestGeneration.current) {
        return;
      }
      loginIdRef.current = "";
      setStatus("error");
      setErrorMessage(describePreparationError(error));
    } finally {
      if (generation === requestGeneration.current) {
        requestInFlight.current = false;
      }
    }
  }, []);

  const initialize = useCallback(
    () => runCaptchaOperation(true),
    [runCaptchaOperation],
  );

  const refreshCaptcha = useCallback(
    () => runCaptchaOperation(false),
    [runCaptchaOperation],
  );

  const recreateSession = useCallback(
    () => runCaptchaOperation(true),
    [runCaptchaOperation],
  );

  const submitLogin = useCallback(async (): Promise<boolean> => {
    if (requestInFlight.current) {
      return false;
    }

    const validationErrors = validateLoginFields(account, password, captcha);
    setFieldErrors(validationErrors);
    setSubmitErrorMessage("");
    if (Object.keys(validationErrors).length > 0) {
      return false;
    }

    if (status !== "ready" || captchaImage === "" || loginIdRef.current === "") {
      setSubmitErrorMessage("请先获取验证码后再登录");
      return false;
    }

    const loginId = loginIdRef.current;
    requestInFlight.current = true;
    requestGeneration.current += 1;
    const generation = requestGeneration.current;
    setSubmitting(true);

    try {
      await login({
        login_id: loginId,
        account,
        password,
        captcha,
      });
      if (generation !== requestGeneration.current) {
        return false;
      }
      loginIdRef.current = "";
      return true;
    } catch (error) {
      if (generation !== requestGeneration.current) {
        return false;
      }

      if (isPendingLoginExpired(error)) {
        setSubmitErrorMessage("登录会话已过期，已重新创建，请重新输入验证码");
        setCaptcha("");
        setCaptchaImage("");
        setErrorMessage("");
        setStatus("preparing");
        loginIdRef.current = "";
        try {
          const created = await loadPendingCaptcha("", true);
          if (generation !== requestGeneration.current) {
            return false;
          }
          loginIdRef.current = created.loginId;
          setCaptchaImage(created.image);
          setStatus("ready");
        } catch (refreshError) {
          if (generation !== requestGeneration.current) {
            return false;
          }
          setStatus("error");
          setErrorMessage(describePreparationError(refreshError));
        }
        return false;
      }

      if (error instanceof ApiError && error.status === 400) {
        setSubmitErrorMessage(error.message);
        setCaptcha("");
        setCaptchaImage("");
        setErrorMessage("");
        setStatus("preparing");
        try {
          const prepared = await loadPendingCaptcha(loginId, false);
          if (generation !== requestGeneration.current) {
            return false;
          }
          loginIdRef.current = prepared.loginId;
          setCaptchaImage(prepared.image);
          setStatus("ready");
        } catch (refreshError) {
          if (generation !== requestGeneration.current) {
            return false;
          }
          setStatus("error");
          setErrorMessage(describePreparationError(refreshError));
        }
        return false;
      }

      setSubmitErrorMessage(describeLoginError(error));
      return false;
    } finally {
      if (generation === requestGeneration.current) {
        requestInFlight.current = false;
        setSubmitting(false);
      }
    }
  }, [account, captcha, captchaImage, password, status]);

  return {
    account,
    password,
    captcha,
    captchaImage,
    status,
    errorMessage,
    submitting,
    submitErrorMessage,
    fieldErrors,
    setAccount,
    setPassword,
    setCaptcha,
    initialize,
    refreshCaptcha,
    recreateSession,
    submitLogin,
    retry: initialize,
  };
}
