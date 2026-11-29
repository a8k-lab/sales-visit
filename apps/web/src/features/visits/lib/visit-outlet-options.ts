import type {
  VisitOutletOption,
  VisitOutletOptionsPage,
} from "@sales-visit/contracts";

import { api } from "@/features/auth/session";

// Keep the API's bounded keyset pages; load every page rather than truncating the
// selector at the directory's default 20 rows. IDs are opaque strings throughout.
export async function loadVisitOutletOptions(isCurrent = () => true) {
  const options = new Map<string, VisitOutletOption>();
  const cursors = new Set<string>();
  let after: string | null = null;
  do {
    if (!isCurrent()) return [];
    const page: VisitOutletOptionsPage = await api(
      `/visits/outlet-options${after === null ? "" : `?after=${encodeURIComponent(after)}`}`
    );
    if (!isCurrent()) return [];
    for (const option of page.items) options.set(option.id, option);
    after = page.next;
    if (after !== null) {
      if (cursors.has(after)) throw new Error("Invalid outlet pagination");
      cursors.add(after);
    }
  } while (after !== null);
  return [...options.values()];
}
