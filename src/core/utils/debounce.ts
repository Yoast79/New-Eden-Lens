/**
 * Returns a debounced version of `fn` that delays invocation until `delayMs`
 * milliseconds have elapsed since the last call.
 */
export function debounce<T extends (...args: never[]) => void>(fn: T, delayMs: number): T & { cancel: () => void } {
  let timer: number | null = null;
  const wrapped = ((...args: Parameters<T>) => {
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      fn(...args);
    }, delayMs);
  }) as T & { cancel: () => void };
  wrapped.cancel = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };
  return wrapped;
}
