"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import axios, { AxiosError } from "axios";

type Advertisement = {
  id: string;
  name: string;
  mediaType: "VIDEO" | "IMAGE";
  mediaUrl: string;
  durationSeconds: number;
};

type NetworkSession = {
  id: string;
  expiresAt: string;
  simulated: boolean;
};

const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL ?? "/api/v1";
const pushRegisteredKey = "guest_push_registered";
const pushDeclinedKey = "guest_push_declined";
const defaultSessionDurationSeconds = Number(
  process.env.NEXT_PUBLIC_SESSION_DURATION_SECONDS ?? 120,
);
const defaultRenewalReminderSeconds = Number(
  process.env.NEXT_PUBLIC_RENEWAL_REMINDER_SECONDS ?? 30,
);
const defaultRenewalGraceSeconds = Number(
  process.env.NEXT_PUBLIC_RENEWAL_GRACE_SECONDS ?? 60,
);

function readPushRegistered() {
  if (typeof window === "undefined") return false;
  return sessionStorage.getItem(pushRegisteredKey) === "true";
}

function readPushDeclined() {
  if (typeof window === "undefined") return false;
  return sessionStorage.getItem(pushDeclinedKey) === "true";
}

function shouldPromptForNotifications(isRenewalAd: boolean) {
  return !isRenewalAd && !readPushRegistered() && !readPushDeclined();
}

function formatRemaining(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

function sessionDurationLabel(seconds: number) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

function renewalAccessMessage(durationSeconds: number) {
  return `Watch an advertisement to get another ${sessionDurationLabel(durationSeconds)} of internet access.`;
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  return Uint8Array.from([...rawData].map((char) => char.charCodeAt(0)));
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(`${label} timed out. Try again.`)), ms);
    promise
      .then((value) => {
        window.clearTimeout(timer);
        resolve(value);
      })
      .catch((error: unknown) => {
        window.clearTimeout(timer);
        reject(error);
      });
  });
}


async function waitForWorkerState(
  worker: ServiceWorker,
  targetState: ServiceWorkerState,
  timeoutMs: number,
) {
  if (worker.state === targetState) return;
  await withTimeout(
    new Promise<void>((resolve, reject) => {
      const onChange = () => {
        if (worker.state === targetState) {
          worker.removeEventListener("statechange", onChange);
          resolve();
        } else if (worker.state === "redundant") {
          worker.removeEventListener("statechange", onChange);
          reject(new Error("Service worker failed to activate"));
        }
      };
      worker.addEventListener("statechange", onChange);
    }),
    timeoutMs,
    "Service worker activation",
  );
}

async function waitForServiceWorkerActive(registration: ServiceWorkerRegistration) {
  if (registration.active) return registration;

  const worker = registration.installing ?? registration.waiting;
  if (worker) {
    await waitForWorkerState(worker, "activated", 15_000);
    return registration;
  }

  await registration.update();
  const nextWorker = registration.installing ?? registration.waiting;
  if (registration.active) return registration;
  if (!nextWorker) {
    throw new Error("Service worker did not start. Open /portal/ with a trailing slash.");
  }
  await waitForWorkerState(nextWorker, "activated", 15_000);
  return registration;
}

async function registerServiceWorker() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    const registration = await navigator.serviceWorker.register("/portal/sw.js", {
      scope: "/portal/",
    });
    return await waitForServiceWorkerActive(registration);
  } catch (error) {
    if (error instanceof Error) throw error;
    return null;
  }
}

async function showPortalNotification(title: string, body: string) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  try {
    const registration = await navigator.serviceWorker?.ready;
    if (registration?.showNotification) {
      await registration.showNotification(title, {
        body,
        tag: "wifi-ad-renewal",
        requireInteraction: true,
        data: { url: "/portal/" },
      });
      return;
    }
    new Notification(title, {
      body,
      tag: "wifi-ad-renewal",
      requireInteraction: true,
    });
  } catch {
    // Ignore browsers that block local notifications.
  }
}

async function registerPushNotifications(
  accessToken: string,
  options?: { force?: boolean; vapidPublicKey?: string | null },
): Promise<{
  ok: boolean;
  reason?: string;
}> {
  if (typeof window === "undefined") {
    return { ok: false, reason: "Browser only" };
  }
  if (!window.isSecureContext && window.location.hostname !== "localhost") {
    return {
      ok: false,
      reason:
        "Notifications need HTTPS. Open the ngrok https:// link (not LAN IP).",
    };
  }
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    return {
      ok: false,
      reason:
        "This browser cannot show outside-app notifications. Use Chrome on Android, or Add to Home Screen on iPhone.",
    };
  }

  try {
    if (Notification.permission === "denied") {
      return {
        ok: false,
        reason:
          "Notification permission blocked. Enable notifications for this site in browser settings.",
      };
    }
    if (Notification.permission === "default") {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        return {
          ok: false,
          reason:
            "Notification permission blocked. Enable notifications for this site in browser settings.",
        };
      }
    }

    const registration = await withTimeout(registerServiceWorker(), 15_000, "Service worker setup");
    if (!registration) {
      return { ok: false, reason: "Unable to register the notification service worker." };
    }

    let vapidPublicKey = options?.vapidPublicKey ?? null;
    if (!vapidPublicKey) {
      const { data: vapid } = await withTimeout(
        axios.get<{ enabled: boolean; publicKey: string | null }>(
          `${apiBaseUrl}/portal/push/vapid-public-key`,
        ),
        10_000,
        "Push server check",
      );
      if (!vapid.enabled || !vapid.publicKey) {
        return { ok: false, reason: "Push server keys are not configured." };
      }
      vapidPublicKey = vapid.publicKey;
    }

    let subscription = await registration.pushManager.getSubscription();
    if (subscription && options?.force) {
      await subscription.unsubscribe();
      subscription = null;
    }
    if (!subscription) {
      subscription = await withTimeout(
        registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        }),
        15_000,
        "Push subscription",
      );
    }

    const json = subscription.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
      return { ok: false, reason: "Push subscription keys were incomplete." };
    }

    await withTimeout(
      axios.post(
        `${apiBaseUrl}/portal/push/subscribe`,
        {
          endpoint: json.endpoint,
          keys: {
            p256dh: json.keys.p256dh,
            auth: json.keys.auth,
          },
        },
        { headers: { Authorization: `Bearer ${accessToken}` }, timeout: 12_000 },
      ),
      15_000,
      "Saving push subscription",
    );
    return { ok: true };
  } catch (error: unknown) {
    if (axios.isAxiosError(error)) {
      const data = error.response?.data as { message?: string | string[] } | undefined;
      if (Array.isArray(data?.message)) return { ok: false, reason: data.message.join(", ") };
      if (typeof data?.message === "string") return { ok: false, reason: data.message };
      return { ok: false, reason: `Push subscribe failed (${error.response?.status ?? "network"}).` };
    }
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "Unable to enable notifications.",
    };
  }
}

function BrandHeader() {
  return (
    <>
      <header className="brand-row">
        <div className="brand-mark" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
        <div className="brand-copy">
          <strong>CONNECT WIFI</strong>

        </div>
      </header>
      <hr className="divider" />
    </>
  );
}

function WifiMark() {
  return (
    <svg className="wifi-icon" viewBox="0 0 64 64" aria-hidden="true">
      <path
        fill="currentColor"
        d="M32 48.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7Zm0-11.2c4.7 0 9 1.7 12.4 4.6l-3.4 3.5A13.4 13.4 0 0 0 32 42c-3.4 0-6.5 1.1-9 3.1l-3.4-3.5A18.7 18.7 0 0 1 32 37.3Zm0-10.8c7.8 0 14.9 2.9 20.4 7.7l-3.5 3.5A24.8 24.8 0 0 0 32 31.2c-6.3 0-12.1 2.1-16.9 5.6l-3.5-3.5A30.5 30.5 0 0 1 32 26.5Zm0-10.7c11 0 21 4.1 28.7 10.9l-3.5 3.5C50.4 24.4 41.6 21 32 21s-18.4 3.4-25.2 9.2l-3.5-3.5C10.9 19.9 21 15.8 32 15.8Z"
      />
    </svg>
  );
}

function CaptivePortalContent() {
  const params = useSearchParams();
  const [name, setName] = useState("");
  const [localMobile, setLocalMobile] = useState("");
  const [email, setEmail] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [code, setCode] = useState("");
  const [guestToken, setGuestToken] = useState("");
  const [advertisement, setAdvertisement] = useState<Advertisement | null>(null);
  const [playbackId, setPlaybackId] = useState("");
  const [session, setSession] = useState<NetworkSession | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [adCountdown, setAdCountdown] = useState(0);
  const [sessionDurationSeconds, setSessionDurationSeconds] = useState(
    defaultSessionDurationSeconds,
  );
  const [renewalReminderSeconds, setRenewalReminderSeconds] = useState(
    defaultRenewalReminderSeconds,
  );
  const [renewalGraceSeconds, setRenewalGraceSeconds] = useState(
    defaultRenewalGraceSeconds,
  );
  const [graceRemainingSeconds, setGraceRemainingSeconds] = useState(0);
  const [heartbeatIntervalSeconds, setHeartbeatIntervalSeconds] = useState(15);
  const [isRenewalAd, setIsRenewalAd] = useState(false);
  const [playlistPosition, setPlaylistPosition] = useState(0);
  const [playlistTotal, setPlaylistTotal] = useState(0);
  const [showReminderPopup, setShowReminderPopup] = useState(false);
  const [pushStatus, setPushStatus] = useState<string>();
  const [pushReady, setPushReady] = useState(() => readPushRegistered());
  const [pushPending, setPushPending] = useState(false);
  const [notificationsAllowed, setNotificationsAllowed] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const vapidPublicKeyRef = useRef<string | null>(null);
  const [stage, setStage] = useState<
    | "welcome"
    | "login"
    | "creative"
    | "enable_alerts"
    | "session"
    | "renewal_reminder"
    | "blocked"
    | "expired"
  >("welcome");
  const [message, setMessage] = useState<string>();
  const [pending, setPending] = useState(false);
  const lastHeartbeat = useRef(0);
  const guestTokenRef = useRef("");
  const portalEnforcedRef = useRef(false);
  const renewalTriggeredRef = useRef(false);
  const reminderSentRef = useRef(false);
  const popupAlertedRef = useRef(false);
  const [locationId, setLocationId] = useState(
    () => params.get("locationId") ?? "",
  );
  const [locationName, setLocationName] = useState<string>();
  const [locationReady, setLocationReady] = useState(false);
  const [locationError, setLocationError] = useState<string>();
  const macAddress = params.get("mac") ?? "00:00:00:00:00:00";
  const mobile = `+91${localMobile.replace(/\D/g, "")}`;

  useEffect(() => {
    let cancelled = false;
    const requestedId = params.get("locationId") ?? "";
    const requestedCode = params.get("code") ?? params.get("locationCode") ?? "";

    async function resolveLocation() {
      setLocationError(undefined);
      try {
        const { data } = await axios.get<{
          id: string;
          name: string;
          code: string;
          fallback?: boolean;
        }>(`${apiBaseUrl}/portal/location`, {
          params: {
            ...(requestedId ? { locationId: requestedId } : {}),
            ...(requestedCode ? { code: requestedCode } : {}),
          },
        });
        if (cancelled) return;
        setLocationId(data.id);
        setLocationName(data.name);
        setLocationReady(true);
        if (typeof window !== "undefined" && data.id !== requestedId) {
          const url = new URL(window.location.href);
          url.searchParams.set("locationId", data.id);
          window.history.replaceState({}, "", url.toString());
        }
      } catch (error: unknown) {
        if (cancelled) return;
        setLocationReady(false);
        if (error instanceof AxiosError && typeof error.response?.data === "object") {
          const data = error.response.data as { message?: string | string[] };
          if (Array.isArray(data.message)) {
            setLocationError(data.message.join(", "));
          } else if (data.message) {
            setLocationError(data.message);
          } else {
            setLocationError("This venue location is unavailable right now.");
          }
        } else {
          setLocationError("This venue location is unavailable right now.");
        }
      }
    }
    void resolveLocation();
    return () => {
      cancelled = true;
    };
  }, [params]);

  useEffect(() => {
    guestTokenRef.current = guestToken;
  }, [guestToken]);

  useEffect(() => {
    if (!guestToken) return;
    void axios
      .get<{ enabled: boolean; publicKey: string | null }>(
        `${apiBaseUrl}/portal/push/vapid-public-key`,
      )
      .then(({ data }) => {
        if (data.enabled && data.publicKey) {
          vapidPublicKeyRef.current = data.publicKey;
          setVapidPublicKey(data.publicKey);
        }
      })
      .catch(() => {
        // Ignore — enable flow will retry.
      });
  }, [guestToken]);

  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    setNotificationsAllowed(Notification.permission === "granted");
  }, [stage, pushPending]);

  useEffect(() => {
    if (stage !== "enable_alerts" && stage !== "session") return;
    void registerServiceWorker().catch(() => {
      // Ignore — enable flow will surface errors.
    });
  }, [stage]);

  function guestHeaders() {
    return { Authorization: `Bearer ${guestToken}` };
  }

  function errorMessage(error: unknown, fallback: string) {
    if (error instanceof AxiosError && typeof error.response?.data === "object") {
      const data = error.response.data as { message?: string | string[] };
      if (Array.isArray(data.message)) return data.message.join(", ");
      if (data.message) return data.message;
    }
    return fallback;
  }

  async function requestOtp() {
    if (!locationId) {
      setMessage("Venue location is not ready yet. Wait a moment and try again.");
      return;
    }
    setPending(true);
    setMessage(undefined);
    try {
      const { data } = await axios.post(`${apiBaseUrl}/auth/otp/request`, {
        locationId,
        mobile,
        macAddress,
        deviceFingerprint: navigator.userAgent,
      });
      setChallengeId(data.challengeId);
      setMessage("Enter the one-time code sent to your mobile number.");
    } catch (error: unknown) {
      setMessage(errorMessage(error, "Unable to send OTP."));
    } finally {
      setPending(false);
    }
  }

  async function verifyOtp() {
    setPending(true);
    setMessage(undefined);
    try {
      const { data } = await axios.post(`${apiBaseUrl}/auth/otp/verify`, {
        locationId,
        challengeId,
        mobile,
        code,
        name,
        email: email || undefined,
        macAddress,
        deviceFingerprint: navigator.userAgent,
      });
      sessionStorage.setItem("guest_access_token", data.accessToken);
      setGuestToken(data.accessToken);
      setSession(null);
      setStage("welcome");
      setMessage(undefined);
    } catch (error: unknown) {
      setMessage(errorMessage(error, "Unable to verify access."));
    } finally {
      setPending(false);
    }
  }

  const beginPlayback = useCallback(
    async (creative: Advertisement, renewal = false) => {
      const { data } = await axios.post(
        `${apiBaseUrl}/playback/start`,
        { advertisementId: creative.id },
        { headers: guestHeaders() },
      );
      lastHeartbeat.current = 0;
      setIsRenewalAd(renewal);
      setAdvertisement(creative);
      setPlaybackId(data.id);
      setAdCountdown(creative.durationSeconds);
      setStage("creative");
    },
    [guestToken],
  );

  const loadNextAd = useCallback(
    async (renewal = false) => {
      const { data } = await axios.get(`${apiBaseUrl}/portal/next-ad`, {
        headers: guestHeaders(),
      });
      if (!data.advertisement) {
        setStage("blocked");
        setMessage(
          "No advertisement is available. Internet access is paused until an ad can be shown.",
        );
        return;
      }
      if (typeof data.playlistPosition === "number") {
        setPlaylistPosition(data.playlistPosition);
      }
      if (typeof data.playlistTotal === "number") {
        setPlaylistTotal(data.playlistTotal);
      }
      await beginPlayback(data.advertisement, renewal);
    },
    [beginPlayback, guestToken],
  );

  const loadGuestLifecycle = useCallback(async () => {
    const { data: sessionData } = await axios.get(`${apiBaseUrl}/portal/session`, {
      headers: guestHeaders(),
    });
    if (sessionData.sessionDurationSeconds) {
      setSessionDurationSeconds(sessionData.sessionDurationSeconds);
    }
    if (sessionData.renewalReminderSeconds) {
      setRenewalReminderSeconds(sessionData.renewalReminderSeconds);
    }
    if (sessionData.renewalGracePeriodSeconds) {
      setRenewalGraceSeconds(sessionData.renewalGracePeriodSeconds);
    }
    if (sessionData.heartbeatIntervalSeconds) {
      setHeartbeatIntervalSeconds(sessionData.heartbeatIntervalSeconds);
    }
    if (sessionData.session) {
      renewalTriggeredRef.current = false;
      reminderSentRef.current = false;
      const remaining =
        typeof sessionData.secondsRemaining === "number"
          ? sessionData.secondsRemaining
          : 0;
      // Stale/overlong sessions must watch an ad again.
      if (remaining <= 0 || remaining > (sessionData.sessionDurationSeconds ?? sessionDurationSeconds)) {
        setSession(null);
        await loadNextAd(remaining <= 0);
        return;
      }
      setSession(sessionData.session);
      setRemainingSeconds(remaining);
      if (typeof sessionData.graceRemainingSeconds === "number") {
        setGraceRemainingSeconds(sessionData.graceRemainingSeconds);
      }
      if (sessionData.renewalDue) {
        setStage("renewal_reminder");
        setMessage(`Your Wi-Fi time ended. ${renewalAccessMessage(sessionData.sessionDurationSeconds ?? sessionDurationSeconds)}`);
        return;
      }
      setStage("session");
      return;
    }
    if (sessionData.renewalRequired) {
      setSession(null);
      setStage("renewal_reminder");
      setMessage(
        `Your Wi-Fi time ended. ${renewalAccessMessage(sessionData.sessionDurationSeconds ?? sessionDurationSeconds)}`,
      );
      return;
    }
    await loadNextAd(false);
  }, [guestToken, loadNextAd, sessionDurationSeconds]);

  const portalMustStayVisible = stage === "creative";

  useEffect(() => {
    portalEnforcedRef.current = portalMustStayVisible;
  }, [portalMustStayVisible]);

  const cutAccessForClosedPortal = useCallback((reason?: string) => {
    const token = guestTokenRef.current;
    if (!token || !portalEnforcedRef.current) return;
    portalEnforcedRef.current = false;
    void fetch(`${apiBaseUrl}/portal/session/disconnect`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: "{}",
      keepalive: true,
    });
    setSession(null);
    setAdvertisement(null);
    setPlaybackId("");
    setIsRenewalAd(false);
    setStage("blocked");
    setMessage(
      reason ??
        "Internet access was paused. Watch an advertisement to reconnect.",
    );
  }, []);

  useEffect(() => {
    const onPageHide = () =>
      cutAccessForClosedPortal(
        "Internet access was paused because the portal was closed. Watch an advertisement to continue.",
      );
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [cutAccessForClosedPortal]);

  const triggerRenewalReminder = useCallback(
    (notify: boolean) => {
      setStage("renewal_reminder");
      setMessage(`Your Wi-Fi time ended. ${renewalAccessMessage(sessionDurationSeconds)}`);
      if (notify) {
        showPortalNotification(
          "CONNECT Wi-Fi",
          `Your free Wi-Fi time ended. Open the portal and watch an ad for ${sessionDurationLabel(sessionDurationSeconds)}.`,
        );
      }
    },
    [sessionDurationSeconds],
  );

  useEffect(() => {
    if (!guestToken || !session) return;
    const tick = async () => {
      try {
        const { data } = await axios.post(
          `${apiBaseUrl}/portal/session/heartbeat`,
          {},
          { headers: guestHeaders() },
        );
        if (data.session) setSession(data.session);
        if (typeof data.graceRemainingSeconds === "number") {
          setGraceRemainingSeconds(data.graceRemainingSeconds);
        }
        if (data.renewalDue && stage === "session") {
          triggerRenewalReminder(document.visibilityState !== "visible");
        }
        if (data.graceRemainingSeconds === 0 && data.renewalDue) {
          setSession(null);
          setStage("blocked");
          setMessage(`Your renewal time ended. ${renewalAccessMessage(sessionDurationSeconds)}`);
        }
      } catch {
        setSession(null);
        setStage("blocked");
        setMessage(`Internet access was paused. ${renewalAccessMessage(sessionDurationSeconds)}`);
      }
    };
    void tick();
    const interval = window.setInterval(() => {
      void tick();
    }, heartbeatIntervalSeconds * 1000);
    return () => window.clearInterval(interval);
  }, [
    guestToken,
    heartbeatIntervalSeconds,
    session?.id,
    stage,
    triggerRenewalReminder,
  ]);

  useEffect(() => {
    const storedToken = sessionStorage.getItem("guest_access_token");
    if (storedToken) setGuestToken(storedToken);
  }, []);

  useEffect(() => {
    if (!guestToken) return;
    void loadGuestLifecycle().catch((error: unknown) => {
      setMessage(errorMessage(error, "Unable to start your guest session."));
      setStage("login");
    });
  }, [guestToken, loadGuestLifecycle]);

  const sendHeartbeat = useCallback(
    async (watchedSeconds: number) => {
      if (!playbackId || !advertisement) return;
      const seconds = Math.min(
        advertisement.durationSeconds,
        Math.floor(watchedSeconds),
      );
      if (seconds <= lastHeartbeat.current) return;
      await axios.post(
        `${apiBaseUrl}/playback/heartbeat`,
        { playbackId, watchedSeconds: seconds },
        { headers: guestHeaders() },
      );
      lastHeartbeat.current = seconds;
    },
    [advertisement, guestToken, playbackId],
  );

  const recordClick = useCallback(async () => {
    if (!playbackId) return;
    await axios.post(
      `${apiBaseUrl}/playback/click`,
      { playbackId },
      { headers: guestHeaders() },
    );
  }, [guestToken, playbackId]);

  const completePlayback = useCallback(async () => {
    if (!playbackId || !advertisement) return;
    await sendHeartbeat(advertisement.durationSeconds);
    const { data } = await axios.post(
      `${apiBaseUrl}/playback/complete`,
      { playbackId, percentComplete: 100 },
      { headers: guestHeaders() },
    );

    // More ads remain in the watch window — play next with no skip.
    if (data.nextAdvertisement && !data.sessionGranted) {
      if (typeof data.playlistTotal === "number") {
        setPlaylistTotal(data.playlistTotal);
      }
      if (typeof data.remainingInPlaylist === "number" && typeof data.playlistTotal === "number") {
        setPlaylistPosition(data.playlistTotal - data.remainingInPlaylist + 1);
      }
      setMessage(undefined);
      await beginPlayback(data.nextAdvertisement, isRenewalAd);
      return;
    }

    setSession(data.session);
    if (data.sessionDurationSeconds) {
      setSessionDurationSeconds(data.sessionDurationSeconds);
    }
    if (data.heartbeatIntervalSeconds) {
      setHeartbeatIntervalSeconds(data.heartbeatIntervalSeconds);
    }
    renewalTriggeredRef.current = false;
    reminderSentRef.current = false;
    const wasRenewalAd = isRenewalAd;
    setIsRenewalAd(false);
    setAdvertisement(null);
    setPlaybackId("");
    setPlaylistPosition(0);
    setPlaylistTotal(0);
    setMessage(undefined);
    setStage(shouldPromptForNotifications(wasRenewalAd) ? "enable_alerts" : "session");
  }, [advertisement, beginPlayback, guestToken, isRenewalAd, playbackId, sendHeartbeat]);

  useEffect(() => {
    if (stage !== "creative" || !advertisement || !playbackId) return;
    const startedAt = Date.now();
    const interval = window.setInterval(() => {
      const elapsed = Math.min(
        advertisement.durationSeconds,
        Math.floor((Date.now() - startedAt) / 1000),
      );
      setAdCountdown(Math.max(0, advertisement.durationSeconds - elapsed));
      if (
        advertisement.mediaType === "IMAGE" &&
        elapsed > 0 &&
        (elapsed === advertisement.durationSeconds || elapsed % 5 === 0)
      ) {
        void sendHeartbeat(elapsed).catch((error: unknown) =>
          setMessage(errorMessage(error, "Unable to record advertisement progress.")),
        );
      }
      if (advertisement.mediaType === "IMAGE" && elapsed >= advertisement.durationSeconds) {
        window.clearInterval(interval);
        void completePlayback().catch((error: unknown) =>
          setMessage(errorMessage(error, "Unable to complete advertisement playback.")),
        );
      }
    }, 500);
    return () => window.clearInterval(interval);
  }, [advertisement, completePlayback, playbackId, sendHeartbeat, stage]);

  useEffect(() => {
    if (
      (stage !== "session" &&
        stage !== "renewal_reminder" &&
        stage !== "enable_alerts") ||
      !session
    ) {
      return;
    }
    const updateCountdown = () => {
      const expiresAtMs = new Date(session.expiresAt).getTime();
      const graceEndsAtMs = expiresAtMs + renewalGraceSeconds * 1000;
      const nowMs = Date.now();
      const seconds = Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000));
      const graceSeconds = Math.max(0, Math.ceil((graceEndsAtMs - nowMs) / 1000));
      setRemainingSeconds(seconds);
      setGraceRemainingSeconds(graceSeconds);

      if (
        seconds > 0 &&
        seconds <= renewalReminderSeconds &&
        !reminderSentRef.current
      ) {
        reminderSentRef.current = true;
        setShowReminderPopup(true);
        setMessage(
          `Your Wi-Fi ends in ${formatRemaining(seconds)}. Watch an advertisement soon to get another ${sessionDurationLabel(sessionDurationSeconds)}.`,
        );
      }

      if (seconds === 0 && !renewalTriggeredRef.current) {
        renewalTriggeredRef.current = true;
        setShowReminderPopup(false);
        if (document.visibilityState === "visible") {
          setMessage(
            `Your ${sessionDurationLabel(sessionDurationSeconds)} ended. Watch this advertisement to get another ${sessionDurationLabel(sessionDurationSeconds)} of internet access.`,
          );
          void loadNextAd(true).catch((error: unknown) =>
            setMessage(errorMessage(error, "Unable to load the renewal advertisement.")),
          );
        } else {
          triggerRenewalReminder(true);
        }
      }

      if (seconds === 0 && graceSeconds === 0) {
        setSession(null);
        setStage("blocked");
        setMessage(`Your renewal time ended. ${renewalAccessMessage(sessionDurationSeconds)}`);
      }
    };
    updateCountdown();
    const interval = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(interval);
  }, [
    loadNextAd,
    renewalGraceSeconds,
    renewalReminderSeconds,
    session,
    sessionDurationSeconds,
    stage,
    triggerRenewalReminder,
  ]);

  const enableBrowserNotifications = useCallback(async () => {
    setPushPending(true);
    setPushStatus("Setting up notifications…");
    try {
      const result = await registerPushNotifications(guestToken, {
        vapidPublicKey: vapidPublicKeyRef.current ?? vapidPublicKey,
      });
      if (result.ok) {
        sessionStorage.setItem(pushRegisteredKey, "true");
        sessionStorage.removeItem(pushDeclinedKey);
        setPushReady(true);
        setPushStatus(
          "Notifications enabled. You should see a confirmation in your notification area.",
        );
        setStage("session");
      } else {
        setPushStatus(result.reason ?? "Notifications unavailable.");
      }
    } catch (error: unknown) {
      setPushStatus(errorMessage(error, "Unable to enable notifications."));
    } finally {
      setPushPending(false);
    }
  }, [guestToken, vapidPublicKey]);

  const skipBrowserNotifications = useCallback(() => {
    sessionStorage.setItem(pushDeclinedKey, "true");
    setPushStatus(
      "Skipped. You will only see reminders while this page stays open.",
    );
    setStage("session");
  }, []);

  useEffect(() => {
    if (!guestToken || stage !== "renewal_reminder") return;
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        setMessage(
          `Your Wi-Fi time ended. Watch this advertisement to get another ${sessionDurationLabel(sessionDurationSeconds)} of internet access.`,
        );
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [guestToken, stage]);

  function resumeWithAd() {
    setShowReminderPopup(false);
    setMessage(undefined);
    void loadNextAd(true).catch((error: unknown) =>
      setMessage(errorMessage(error, "Unable to load the advertisement.")),
    );
  }

  function remindLater() {
    setShowReminderPopup(false);
  }

  function reconnect() {
    sessionStorage.removeItem("guest_access_token");
    sessionStorage.removeItem(pushRegisteredKey);
    sessionStorage.removeItem(pushDeclinedKey);
    setGuestToken("");
    setAdvertisement(null);
    setPlaybackId("");
    setSession(null);
    setChallengeId("");
    setCode("");
    setPushReady(false);
    setPushStatus(undefined);
    renewalTriggeredRef.current = false;
    reminderSentRef.current = false;
    popupAlertedRef.current = false;
    setShowReminderPopup(false);
    setIsRenewalAd(false);
    setMessage("Sign in again to reconnect to Wi-Fi.");
    setStage("login");
  }

  return (
    <main className="shell">
      <section className="portal-frame">
        <BrandHeader />

        {stage === "welcome" && (
          <div className="hero">
            <WifiMark />
            <h1 className="headline">Free Wi-Fi</h1>
            <button className="button" type="button" onClick={() => setStage("login")}>
              Connect to free Wi-Fi
            </button>
            <p className="subcopy">Enjoy free internet access at CONNECT WIFI</p>
          </div>
        )}

        {stage === "login" && (
          <>
            <h2 className="section-title">Login to access free Wi-Fi</h2>
            <p className="section-hint">Log in with your mobile number</p>
            {!locationReady && !locationError && (
              <p className="section-hint">Checking venue location…</p>
            )}
            {locationError && <p className="error-message">{locationError}</p>}
            {locationReady && locationName && (
              <p className="section-hint">Venue: {locationName}</p>
            )}
            {locationReady && locationId && (
              <form
                className="portal-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void (challengeId ? verifyOtp() : requestOtp());
                }}
              >
                <label>
                  Full name
                  <input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Enter your name"
                    required
                  />
                </label>
                <label>
                  Mobile number
                  <div className="mobile-row">
                    <select defaultValue="+91" aria-label="Country code" disabled>
                      <option value="+91">+91</option>
                    </select>
                    <input
                      value={localMobile}
                      onChange={(event) => setLocalMobile(event.target.value)}
                      placeholder="Enter your mobile number"
                      inputMode="numeric"
                      pattern="[0-9]{10}"
                      minLength={10}
                      maxLength={10}
                      required
                    />
                    {!challengeId && (
                      <button
                        className="otp-trigger"
                        type="submit"
                        disabled={pending || localMobile.length < 10}
                      >
                        Get OTP
                      </button>
                    )}
                  </div>
                </label>
                <label>
                  Email (optional)
                  <input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="guest@example.com"
                  />
                </label>
                {challengeId && (
                  <label>
                    One-time code
                    <input
                      value={code}
                      onChange={(event) => setCode(event.target.value)}
                      placeholder="Enter OTP"
                      inputMode="numeric"
                      required
                    />
                  </label>
                )}
                {message && <p className="status-message">{message}</p>}
                <button className="button" disabled={pending}>
                  {pending
                    ? "Please wait…"
                    : challengeId
                      ? "Continue"
                      : "Continue"}
                </button>
                <div className="legal">
                  <a href="#">Terms &amp; Co.</a>
                  <a href="#">Privacy Policy</a>
                </div>
              </form>
            )}
          </>
        )}

        {stage === "creative" && advertisement && (
          <section aria-live="polite">
            <h2 className="section-title">
              {isRenewalAd ? "Renew your Wi-Fi access" : "Sponsored message"}
            </h2>
            <p className="section-hint">
              {playlistTotal > 1
                ? `Ad ${playlistPosition} of ${playlistTotal} this cycle — watch with no skips to ${
                    isRenewalAd ? "renew" : "start"
                  } your ${sessionDurationLabel(sessionDurationSeconds)} of Wi-Fi.`
                : isRenewalAd
                  ? `Watch this advertisement to get another ${sessionDurationLabel(sessionDurationSeconds)} of internet access.`
                  : `Watch this advertisement to start your ${sessionDurationLabel(sessionDurationSeconds)} of free Wi-Fi.`}
            </p>
            <div className="ad-frame">
              <div
                className="ad-progress"
                role="progressbar"
                aria-label="Advertisement progress"
                aria-valuemin={0}
                aria-valuemax={advertisement.durationSeconds}
                aria-valuenow={Math.max(
                  0,
                  advertisement.durationSeconds - adCountdown,
                )}
              >
                <span
                  className="ad-progress-bar"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.max(
                        0,
                        ((advertisement.durationSeconds - adCountdown) /
                          Math.max(1, advertisement.durationSeconds)) *
                          100,
                      ),
                    )}%`,
                  }}
                />
              </div>
              {advertisement.mediaType === "VIDEO" ? (
                <video
                  className="creative"
                  autoPlay
                  muted
                  playsInline
                  controls={false}
                  preload="auto"
                  src={advertisement.mediaUrl}
                  onClick={() => void recordClick()}
                  onLoadedData={(event) => {
                    void event.currentTarget.play().catch(() => {
                      setMessage("Tap the video to start the advertisement.");
                    });
                  }}
                  onTimeUpdate={(event) => {
                    const seconds = Math.floor(event.currentTarget.currentTime);
                    setAdCountdown(
                      Math.max(0, advertisement.durationSeconds - seconds),
                    );
                    if (
                      seconds === advertisement.durationSeconds ||
                      seconds - lastHeartbeat.current >= 5
                    ) {
                      void sendHeartbeat(seconds).catch((error: unknown) =>
                        setMessage(
                          errorMessage(
                            error,
                            "Unable to record advertisement progress.",
                          ),
                        ),
                      );
                    }
                  }}
                  onEnded={() =>
                    void completePlayback().catch((error: unknown) =>
                      setMessage(
                        errorMessage(
                          error,
                          "Unable to complete advertisement playback.",
                        ),
                      ),
                    )
                  }
                  onError={() =>
                    setMessage(
                      "Unable to load this video ad on your device. Try again or contact support.",
                    )
                  }
                />
              ) : (
                <button
                  type="button"
                  className="creative-button"
                  onClick={() => void recordClick()}
                >
                  <img
                    className="creative"
                    src={advertisement.mediaUrl}
                    alt={advertisement.name}
                    onError={(event) => {
                      event.currentTarget.src = "/portal/ads/welcome.svg";
                      setMessage(
                        "Ad image was blocked by the browser. Showing a local fallback ad.",
                      );
                    }}
                  />
                </button>
              )}
              <div className="ad-meta">
                <strong>Exclusive offer</strong>
                <h3>{advertisement.name}</h3>
                <button className="button" type="button" onClick={() => void recordClick()}>
                  Visit offer
                </button>
              </div>
            </div>
            {message && <p className="status-message">{message}</p>}
          </section>
        )}

        {stage === "enable_alerts" && session && (
          <section className="status-card renewal-card" aria-live="polite">
            <WifiMark />
            <p className="section-title">Enable notifications</p>
            <p className="reminder-banner">
              Allow notifications so we can remind you before your Wi-Fi ends — even if you
              switch to another app or tab.
            </p>
            <p className="muted">
              {notificationsAllowed
                ? "Notifications are allowed in your browser. Tap below to finish setup."
                : "After you allow, check your notification area for a confirmation message."}
            </p>
            <button
              className="button"
              type="button"
              disabled={pushPending}
              onClick={() => void enableBrowserNotifications()}
            >
              {pushPending
                ? "Enabling…"
                : notificationsAllowed
                  ? "Save notifications"
                  : "Allow notifications"}
            </button>
            <button
              className="button button-danger"
              type="button"
              disabled={pushPending}
              onClick={skipBrowserNotifications}
            >
              Continue without notifications
            </button>
            {pushStatus && <p className="status-message">{pushStatus}</p>}
          </section>
        )}

        {stage === "session" && session && (
          <section className="status-card" aria-live="polite">
            <WifiMark />
            <p className="connected">You are connected</p>
            <p>Wi-Fi access expires in {formatRemaining(remainingSeconds)}.</p>
            {message && <p className="reminder-banner">{message}</p>}
            {pushReady && (
              <p className="muted">
                Notifications are on. We will remind you before your Wi-Fi ends, even if
                you leave this page.
              </p>
            )}
            {pushStatus && <p className="status-message">{pushStatus}</p>}
            {showReminderPopup && remainingSeconds > 0 && (
              <div className="renewal-popup" role="dialog" aria-live="assertive">
                <p className="section-title">Renewal Reminder</p>
                <p className="muted">
                  Your internet ends in {formatRemaining(remainingSeconds)}. Watch an ad
                  now and get another {sessionDurationLabel(sessionDurationSeconds)}.
                </p>
                <div className="renewal-popup-actions">
                  <button className="button" type="button" onClick={resumeWithAd}>
                    Watch ad now
                  </button>
                  <button className="button button-danger" type="button" onClick={remindLater}>
                    Remind me later
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {stage === "renewal_reminder" && (
          <section className="status-card renewal-card" aria-live="polite">
            <p className="section-title">Renew your Wi-Fi</p>
            <p className="reminder-banner">
              {message ||
                `Your Wi-Fi time ended. ${renewalAccessMessage(sessionDurationSeconds)}`}
            </p>
            {session && graceRemainingSeconds > 0 ? (
              <p className="muted">
                Internet stays on for {formatRemaining(graceRemainingSeconds)} while you
                decide. After that, access pauses until you watch the ad.
              </p>
            ) : (
              <p className="muted">
                Watch the advertisement now to restore your internet access.
              </p>
            )}
            <button className="button" type="button" onClick={resumeWithAd}>
              Watch advertisement
            </button>
          </section>
        )}

        {stage === "blocked" && (
          <section className="status-card" aria-live="polite">
            <p className="section-title">Internet access paused</p>
            <p className="muted">
              {message ||
                "You are still connected to Wi-Fi, but internet access is paused. Watch an advertisement to continue."}
            </p>
            <button className="button" type="button" onClick={resumeWithAd}>
              Watch advertisement
            </button>
            <button className="button button-danger" type="button" onClick={reconnect}>
              Sign in with another number
            </button>
          </section>
        )}

        {stage === "expired" && (
          <section className="status-card" aria-live="polite">
            <p className="section-title">Access cut</p>
            <p className="muted">
              {message ||
                "Your Wi-Fi session ended. Sign in again and watch an ad to reconnect."}
            </p>
            <button className="button" type="button" onClick={reconnect}>
              Sign in again
            </button>
          </section>
        )}
      </section>
    </main>
  );
}

export default function CaptivePortalHomePage() {
  return (
    <Suspense fallback={<main className="shell">Loading captive portal…</main>}>
      <CaptivePortalContent />
    </Suspense>
  );
}
