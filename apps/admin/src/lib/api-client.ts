import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";

let accessToken: string | undefined;
let refreshRequest: Promise<string | undefined> | undefined;
let bootstrapRequest: Promise<string | undefined> | undefined;

type RetriableConfig = InternalAxiosRequestConfig & { _retry?: boolean };

export const apiClient = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_BASE_URL ?? "/api/v1",
  withCredentials: true,
});

apiClient.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

async function refreshAccessToken(): Promise<string | undefined> {
  refreshRequest ??= apiClient
    .post<{ accessToken: string }>("/auth/refresh")
    .then((response) => {
      accessToken = response.data.accessToken;
      return accessToken;
    })
    .catch(() => {
      accessToken = undefined;
      return undefined;
    })
    .finally(() => {
      refreshRequest = undefined;
    });
  return refreshRequest;
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (!axios.isAxiosError(error) || error.response?.status !== 401) {
      return Promise.reject(error);
    }

    const config = error.config as RetriableConfig | undefined;
    const requestUrl = config?.url;
    if (
      !config ||
      config._retry ||
      requestUrl === "/auth/refresh" ||
      requestUrl?.startsWith("/auth/admin/") ||
      requestUrl?.startsWith("/auth/otp/")
    ) {
      return Promise.reject(error);
    }

    const token = await refreshAccessToken();
    if (!token) return Promise.reject(error);

    config._retry = true;
    config.headers = config.headers ?? {};
    config.headers.Authorization = `Bearer ${token}`;
    return apiClient.request(config);
  },
);

/** Restore access token from the refresh cookie before protected pages query the API. */
export function ensureAccessToken(): Promise<string | undefined> {
  if (accessToken) return Promise.resolve(accessToken);
  bootstrapRequest ??= refreshAccessToken().finally(() => {
    bootstrapRequest = undefined;
  });
  return bootstrapRequest;
}

export function setAccessToken(token: string | undefined): void {
  accessToken = token;
}

export function getAccessToken(): string | undefined {
  return accessToken;
}

export function apiErrorMessage(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) return fallback;
  const status = error.response?.status;
  if (status === 401) return "Your session expired. Sign in again and retry.";
  const data = error.response?.data as { message?: string | string[] } | undefined;
  if (Array.isArray(data?.message)) return data.message.join(", ");
  if (typeof data?.message === "string" && data.message.trim()) return data.message;
  return fallback;
}

export type { AxiosError };
