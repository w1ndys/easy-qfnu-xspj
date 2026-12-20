import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../../api/http";
import {
  clearSessionId,
  createSession,
  fetchCaptcha,
  getSessionId,
  isSessionExpiredError,
} from "../../api/sessions";

export type LoginPreparationStatus = "preparing" | "ready" | "error";

async function fetchCaptchaForExistingSession(sessionId: string): Promise<string> {
  try {
    return await fetchCaptcha(sessionId);
  } catch (error) {
    if (!isSessionExpiredError(error)) {
      throw error;
    }

    clearSessionId();
    const replacementSessionId = await createSession();
    return fetchCaptcha(replacementSessionId);
  }
}

async function prepareCaptcha(): Promise<string> {
  const currentSessionId = getSessionId();
  if (currentSessionId !== "") {
    return fetchCaptchaForExistingSession(currentSessionId);
  }

  const newSessionId = await createSession();
  return fetchCaptcha(newSessionId);
}

async function recreateSessionAndFetchCaptcha(): Promise<string> {
  clearSessionId();
  const newSessionId = await createSession();
  return fetchCaptcha(newSessionId);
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

export function useLoginFlow() {
  const [account, setAccount] = useState("");
  const [password, setPassword] = useState("");
  const [captcha, setCaptcha] = useState("");
  const [captchaImage, setCaptchaImage] = useState("");
  const [status, setStatus] = useState<LoginPreparationStatus>("preparing");
  const [errorMessage, setErrorMessage] = useState("");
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
    setCaptcha("");
    setCaptchaImage("");

    try {
      const image = forceNewSession
        ? await recreateSessionAndFetchCaptcha()
        : await prepareCaptcha();
      if (generation !== requestGeneration.current) {
        return;
      }
      setCaptchaImage(image);
      setStatus("ready");
    } catch (error) {
      if (generation !== requestGeneration.current) {
        return;
      }
      setStatus("error");
      setErrorMessage(describePreparationError(error));
    } finally {
      if (generation === requestGeneration.current) {
        requestInFlight.current = false;
      }
    }
  }, []);

  const initialize = useCallback(
    () => runCaptchaOperation(false),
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

  return {
    account,
    password,
    captcha,
    captchaImage,
    status,
    errorMessage,
    setAccount,
    setPassword,
    setCaptcha,
    initialize,
    refreshCaptcha,
    recreateSession,
    retry: initialize,
  };
}
