import { Link, useRouterState, useSearch } from "@tanstack/react-router";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { useAccount } from "@/features/auth/session";
import { validateVisitSearch } from "@/features/visits/lib/filter-visits";

import { dashboardBreadcrumb } from "./breadcrumb-config";

export function DashboardBreadcrumbs() {
  const location = useRouterState({ select: (state) => state.location });
  const account = useAccount();
  const kind = useSearch({
    from: "/dashboard/directory",
    shouldThrow: false,
    select: (search) => search.kind,
  });
  const page = dashboardBreadcrumb(location.pathname, account?.role, kind);
  if (!page) return null;
  const parent = page.parent;
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap">
        {parent && (
          <>
            <BreadcrumbItem className="min-w-0 shrink">
              <BreadcrumbLink
                render={
                  <Link
                    to={parent.to}
                    search={
                      parent.kind
                        ? { kind: parent.kind }
                        : parent.to === "/visits"
                          ? validateVisitSearch({
                              ...location.search,
                              offset:
                                typeof location.search.offset === "string"
                                  ? location.search.offset
                                  : undefined,
                            })
                          : {}
                    }
                  />
                }
                className="truncate"
                title={parent.title}
              >
                {parent.title}
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
          </>
        )}
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbPage className="truncate" title={page.title}>
            {page.title}
          </BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}
