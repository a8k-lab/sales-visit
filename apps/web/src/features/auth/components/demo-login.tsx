import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

import { api, ApiError, roleLabel, type Account } from "../session";

export type DemoAccounts = {
  environment: "local" | "staging";
  items: Account[];
};
export function useDemoAccounts() {
  const [data, setData] = useState<DemoAccounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(false);
    void api<DemoAccounts>("/auth/demo/accounts")
      .then((result) => {
        if (current) setData(result);
      })
      .catch((failure) => {
        if (current && !(failure instanceof ApiError && failure.status === 404))
          setError(true);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [revision]);
  return {
    data,
    loading,
    error,
    retry: () => setRevision((value) => value + 1),
  };
}
export function DemoLogin({
  disabled,
  onLogin,
}: {
  disabled: boolean;
  onLogin: (userId: string) => Promise<void>;
}) {
  const { data, loading, error, retry } = useDemoAccounts();
  if (loading)
    return (
      <div className="flex flex-col gap-2">
        <Separator />
        <p role="status" className="text-muted-foreground">
          Memuat akun demo…
        </p>
        <Skeleton className="h-9 w-full" aria-hidden="true" />
      </div>
    );
  if (error)
    return (
      <div className="flex flex-col gap-2">
        <Separator />
        <p role="alert" className="text-muted-foreground">
          Akun demo tidak bisa dimuat.
        </p>
        <Button variant="outline" disabled={disabled} onClick={retry}>
          Coba lagi
        </Button>
      </div>
    );
  if (!data) return null;
  return (
    <section className="flex flex-col gap-3" aria-labelledby="demo-title">
      <Separator />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="demo-title" className="font-semibold">
          Masuk dengan akun demo
        </h2>
        <Badge variant="secondary">
          {data.environment === "local" ? "Lokal" : "Staging"}
        </Badge>
      </div>
      <p className="text-muted-foreground">
        Pilih akun untuk masuk tanpa kata sandi. Perubahan hanya tersimpan di
        lingkungan demo.
      </p>
      {!data.items.length && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Belum ada akun demo aktif</EmptyTitle>
            <EmptyDescription>
              Hubungi Admin untuk menyiapkan akun demo.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {data.items.length > 0 && (
        <div className="relative -m-1 flex max-h-48 flex-col gap-3 overflow-y-auto p-1">
          {(["owner", "admin", "supervisor", "sales_force"] as const).map(
            (role) => {
              const items = data.items.filter((item) => item.role === role);
              return items.length ? (
                <div key={role} className="flex flex-col gap-2">
                  <h3 className="text-sm font-medium">{roleLabel(role)}</h3>
                  {items.map((item) => (
                    <Button
                      key={item.id}
                      variant="outline"
                      disabled={disabled}
                      className="h-auto min-h-9 justify-start py-1.5 text-left wrap-anywhere whitespace-normal"
                      onClick={() => void onLogin(item.id)}
                    >
                      {item.name}
                      <span className="sr-only">, {roleLabel(role)}</span>
                    </Button>
                  ))}
                </div>
              ) : null;
            }
          )}
        </div>
      )}
    </section>
  );
}
