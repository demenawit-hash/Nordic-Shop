"use client";

type PostHog = typeof import("posthog-js").default;

let started = false;
let ph: PostHog | null = null;
const queue: [string, Record<string, unknown>][] = [];

export function initAnalytics() {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (started || !key || typeof window === "undefined") return;
  started = true;
  void import("posthog-js").then(({ default: posthog }) => {
    posthog.init(key, {
    api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://eu.i.posthog.com",
    capture_pageview: true,
    persistence: "memory", // cookieless by default; switch after adding a consent banner
    autocapture: false,
    disable_session_recording: true,
    });
    ph = posthog;
    if (pendingIdentity) posthog.identify(pendingIdentity);
    for (const [e, p] of queue.splice(0)) posthog.capture(e, p);
  });
}

/** Client-side funnel event. Never pass images, emails or addresses. */
export function trackClient(event: string, props: Record<string, unknown> = {}) {
  if (!started) return;
  if (ph) ph.capture(event, props);
  else queue.push([event, props]);
}

let pendingIdentity: string | null = null;

/** Identify with our anonymous profile id so server + client events join up in PostHog funnels. */
export function identifyClient(profileId: string) {
  if (ph) ph.identify(profileId);
  else pendingIdentity = profileId;
}

const UTM_KEY = "pp_utm";
const UTM_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid"];

/** Store first-touch attribution so it can be attached to the order. */
export function captureUtm() {
  try {
    const params = new URLSearchParams(window.location.search);
    const found: Record<string, string> = {};
    for (const p of UTM_PARAMS) {
      const v = params.get(p);
      if (v) found[p] = v.slice(0, 200);
    }
    if (Object.keys(found).length && !localStorage.getItem(UTM_KEY)) {
      localStorage.setItem(UTM_KEY, JSON.stringify({ ...found, landing: window.location.pathname }));
    }
  } catch {
    /* storage unavailable */
  }
}

export function getUtm(): Record<string, string> | undefined {
  try {
    const raw = localStorage.getItem(UTM_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : undefined;
  } catch {
    return undefined;
  }
}
