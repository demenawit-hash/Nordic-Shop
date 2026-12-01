"use client";

import { useEffect } from "react";
import { captureUtm, initAnalytics } from "@/lib/client/analytics";

export function AnalyticsProvider() {
  useEffect(() => {
    initAnalytics();
    captureUtm();
  }, []);
  return null;
}

/** Fire a client event once on mount. */
export function TrackOnMount({ event, props }: { event: string; props?: Record<string, unknown> }) {
  useEffect(() => {
    import("@/lib/client/analytics").then(({ trackClient }) => trackClient(event, props));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

/** Joins client events to the server-side profile id. */
export function IdentifyProfile({ id }: { id: string | null }) {
  useEffect(() => {
    if (id) import("@/lib/client/analytics").then(({ identifyClient }) => identifyClient(id));
  }, [id]);
  return null;
}
