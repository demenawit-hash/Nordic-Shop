import { ProviderError } from "@/lib/errors";

/** fetch with timeout that converts failures into retryable/non-retryable ProviderErrors. */
export async function providerFetch(provider: string, url: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const { timeoutMs = 60_000, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(url, { ...rest, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new ProviderError(provider, `network error: ${(err as Error).message}`, true);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
    throw new ProviderError(provider, `HTTP ${res.status}: ${body.slice(0, 500)}`, retryable, res.status);
  }
  return res;
}

export async function downloadImage(provider: string, url: string): Promise<Buffer> {
  const res = await providerFetch(provider, url, { timeoutMs: 60_000 });
  return Buffer.from(await res.arrayBuffer());
}
