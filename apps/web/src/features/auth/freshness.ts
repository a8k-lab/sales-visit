// No polling or push infrastructure. Coalesce browser lifecycle events and
// revalidate current route loaders when an operational tab becomes active again.
export function installFreshness(
  revalidate: () => Promise<unknown>,
  target = window,
  page = document,
  now = Date.now
) {
  let pending = false,
    last = -Infinity,
    disposed = false;
  const refresh = () => {
    if (
      disposed ||
      pending ||
      page.visibilityState === "hidden" ||
      now() - last < 15000
    )
      return;
    pending = true;
    last = now();
    void revalidate()
      .catch(() => {})
      .finally(() => {
        pending = false;
      });
  };
  target.addEventListener("focus", refresh);
  target.addEventListener("online", refresh);
  page.addEventListener("visibilitychange", refresh);
  return () => {
    disposed = true;
    target.removeEventListener("focus", refresh);
    target.removeEventListener("online", refresh);
    page.removeEventListener("visibilitychange", refresh);
  };
}
