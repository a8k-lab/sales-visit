import { MapPinIcon, UserGearIcon, SignOutIcon } from "@phosphor-icons/react";
import { Link, useRouterState, useSearch } from "@tanstack/react-router";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { logout, useAccount, roleLabel } from "@/features/auth/session";

import { navigationFor, navigationActive } from "./navigation";

// Adapted from the official shadcn/ui sidebar-07 block (Base UI / nova).
export function AppSidebar() {
  const account = useAccount();
  const location = useRouterState({ select: (state) => state.location });
  const directoryKind =
    useSearch({
      from: "/dashboard/directory",
      shouldThrow: false,
      select: (search) => search.kind,
    }) ?? "sales-force";
  const { setOpenMobile } = useSidebar();
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState("");
  const items = navigationFor(account?.role);
  return (
    <Sidebar collapsible="icon" variant="inset">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              tooltip="Sales Visit"
              className="group-data-[collapsible=icon]:justify-center"
              render={
                <Link
                  to={
                    account?.role === "sales_force" ? "/workspace" : "/overview"
                  }
                />
              }
              onClick={() => setOpenMobile(false)}
            >
              <MapPinIcon aria-hidden="true" />
              <span className="truncate font-semibold group-data-[collapsible=icon]:hidden">
                Sales Visit
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {[...new Set(items.map((item) => item.group))].map((group) => (
          <SidebarGroup key={group}>
            <SidebarGroupLabel>{group}</SidebarGroupLabel>
            <nav aria-label={group}>
              <SidebarMenu>
                {items
                  .filter((item) => item.group === group)
                  .map((item) => {
                    const kind = "kind" in item ? item.kind : undefined;
                    const active = navigationActive(
                      item,
                      location.pathname,
                      directoryKind
                    );
                    return (
                      <SidebarMenuItem key={item.title}>
                        <SidebarMenuButton
                          tooltip={item.title}
                          isActive={active}
                          render={
                            <Link
                              to={item.to}
                              search={kind ? { kind } : {}}
                              aria-current={active ? "page" : undefined}
                            />
                          }
                          onClick={() => setOpenMobile(false)}
                        >
                          <item.icon aria-hidden="true" />
                          <span>{item.title}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
              </SidebarMenu>
            </nav>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <Dialog>
          <SidebarMenu>
            <SidebarMenuItem>
              <DialogTrigger
                render={
                  <SidebarMenuButton
                    size="lg"
                    tooltip="Akun dan keluar"
                    className="group-data-[collapsible=icon]:justify-center"
                  />
                }
                aria-label="Akun dan keluar"
              >
                <UserGearIcon aria-hidden="true" />
                <span className="grid min-w-0 text-left group-data-[collapsible=icon]:hidden">
                  <span className="truncate">{account?.name}</span>
                  <span className="text-muted-foreground truncate text-xs">
                    {account && roleLabel(account.role)}
                  </span>
                </span>
              </DialogTrigger>
            </SidebarMenuItem>
          </SidebarMenu>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Akun</DialogTitle>
              <DialogDescription className="break-words">
                {account?.name} · {account && roleLabel(account.role)}
              </DialogDescription>
            </DialogHeader>
            {error && <p role="alert">{error}</p>}
            <Button
              variant="outline"
              disabled={loggingOut}
              onClick={() => {
                setLoggingOut(true);
                setError("");
                void logout()
                  .then(() => window.location.replace("/login"))
                  .catch(() => {
                    setLoggingOut(false);
                    setError("Gagal keluar. Periksa koneksi lalu coba lagi.");
                  });
              }}
            >
              <SignOutIcon data-icon="inline-start" />
              {loggingOut ? "Keluar…" : "Keluar"}
            </Button>
          </DialogContent>
        </Dialog>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
