import {
  classifyProviderError,
  ProviderAdapterError,
  ProviderTimeoutError,
} from "../provider.errors";

/**
 * Enforces exactly one provider attempt bounded by timeoutMs. A timeout aborts
 * the request signal and rejects with a sanitized AI_TIMEOUT error; the race
 * never retries and attaches handlers to the underlying promise so late
 * rejections cannot become unhandled.
 */
export async function runProviderCall<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new ProviderTimeoutError());
      }, timeoutMs);
    });
    return await Promise.race([operation(controller.signal), timeoutPromise]);
  } catch (error) {
    if (error instanceof ProviderAdapterError) throw error;
    throw classifyProviderError(error);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
