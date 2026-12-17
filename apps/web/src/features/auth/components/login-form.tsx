import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import {
  api,
  finishDemoLogin,
  finishLogin,
  restoreSession,
  safeReturn,
  currentAccount,
} from "../session";
import { DemoLogin } from "./demo-login";

interface TelegramLogin {
  auth(
    options: {
      client_id: number;
      scope: ["profile"];
      nonce: string;
      lang: string;
    },
    callback: (result?: { id_token?: string; error?: string } | null) => void
  ): void;
  close(): void;
}
declare global {
  interface Window {
    Telegram?: { Login: TelegramLogin };
  }
}
let sdk: Promise<void> | undefined;
function loadSdk() {
  return (sdk ??= new Promise<void>((resolve, reject) => {
    if (window.Telegram?.Login) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    const timer = window.setTimeout(() => {
      script.remove();
      sdk = undefined;
      reject(
        new Error(
          "Telegram tidak dapat dimuat. Periksa koneksi lalu coba lagi."
        )
      );
    }, 15000);
    script.src = "https://oauth.telegram.org/js/telegram-login.js?6";
    script.async = true;
    script.addEventListener(
      "load",
      () => {
        clearTimeout(timer);
        if (!window.Telegram?.Login) {
          script.remove();
          sdk = undefined;
          reject(new Error("Telegram tidak dapat dimuat."));
          return;
        }
        resolve();
      },
      { once: true }
    );
    script.addEventListener(
      "error",
      () => {
        clearTimeout(timer);
        script.remove();
        sdk = undefined;
        reject(new Error("Telegram tidak dapat dimuat."));
      },
      { once: true }
    );
    document.head.append(script);
  }));
}
interface Ready {
  clientId: number;
  challenge: string;
  nonce: string;
  expiresAt: number;
}
const destination = () =>
  currentAccount()?.role === "sales_force"
    ? "/workspace"
    : safeReturn(new URLSearchParams(location.search).get("redirect"));
export function LoginForm() {
  const [preparing, setPreparing] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [ready, setReady] = useState<Ready | null>(null);
  const [busy, setBusy] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [message, setMessage] = useState("");
  const attempt = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const mounted = useRef(false);
  const preparingRef = useRef(false);
  // Survives Strict Mode's effect cleanup/setup cycle without issuing a
  // second challenge. A real remount/reload always starts a fresh transaction.
  const preparation = useRef<Promise<Ready> | null>(null);
  // Shared synchronous guard: neither login method may start while the other is pending.
  const busyRef = useRef(false);
  async function prepare(preserveMessage = false) {
    if (preparingRef.current || busyRef.current) return;
    preparingRef.current = true;
    const current = ++attempt.current;
    setPreparing(true);
    setReady(null);
    if (!preserveMessage) setMessage("Menyiapkan login…");
    try {
      const pending = (preparation.current ??= Promise.all([
        api<{ clientId: number }>("/auth/config"),
        api<Omit<Ready, "clientId">>("/auth/challenge", { method: "POST" }),
        loadSdk(),
      ])
        .then(([config, challenge]) => ({
          ...challenge,
          clientId: config.clientId,
        }))
        .finally(() => {
          preparation.current = null;
        }));
      const prepared = await pending;
      if (!mounted.current || attempt.current !== current) return;
      if (prepared.expiresAt <= Date.now() + 5000)
        throw new Error("Expired preparation");
      setReady(prepared);
      if (!preserveMessage)
        setMessage(
          "Pilih tombol Masuk dengan Telegram. Telegram akan terbuka di jendela baru."
        );
    } catch {
      if (mounted.current && attempt.current === current)
        setMessage("Belum bisa masuk. Periksa koneksi lalu coba lagi.");
    } finally {
      if (mounted.current && attempt.current === current) {
        preparingRef.current = false;
        setPreparing(false);
      }
    }
  }
  useEffect(() => {
    mounted.current = true;
    void prepare();
    void restoreSession()
      .then((account) => {
        if (account && mounted.current) location.replace(destination());
      })
      .catch(() => {});
    return () => {
      mounted.current = false;
      preparingRef.current = false;
      attempt.current++;
      clearTimeout(timer.current);
      window.Telegram?.Login.close();
    };
  }, []);
  useEffect(() => {
    if (!ready || busy || demoBusy) return;
    const expiry = window.setTimeout(
      () => {
        setReady(null);
        void prepare();
      },
      Math.max(0, ready.expiresAt - Date.now() - 5000)
    );
    return () => clearTimeout(expiry);
  }, [ready, busy, demoBusy]);
  async function loginDemo(userId: string) {
    if (preparingRef.current || busyRef.current) return;
    busyRef.current = true;
    setDemoBusy(true);
    setMessage("Memverifikasi akun demo…");
    try {
      await finishDemoLogin(userId);
      if (mounted.current) location.replace(destination());
    } catch {
      if (mounted.current) {
        busyRef.current = false;
        setDemoBusy(false);
        setMessage(
          "Tidak bisa masuk dengan akun demo. Periksa koneksi dan status akun, lalu coba lagi."
        );
      }
    }
  }
  function cancel(text = "Proses masuk dibatalkan. Coba lagi.") {
    attempt.current++;
    clearTimeout(timer.current);
    window.Telegram?.Login.close();
    busyRef.current = false;
    setBusy(false);
    setVerifying(false);
    setReady(null);
    setMessage(text);
    // Never reuse a cancelled, consumed or failed challenge.
    void prepare(true);
  }
  function open() {
    if (
      busyRef.current ||
      preparingRef.current ||
      !ready ||
      !window.Telegram?.Login
    )
      return;
    if (ready.expiresAt <= Date.now() + 5000) {
      setReady(null);
      void prepare();
      return;
    }
    const current = ++attempt.current;
    busyRef.current = true;
    setBusy(true);
    setMessage(
      "Selesaikan proses masuk di jendela Telegram. Jika tidak muncul, izinkan pop-up."
    );
    timer.current = window.setTimeout(
      () =>
        cancel(
          "Waktu masuk habis atau pop-up diblokir. Izinkan pop-up lalu coba lagi."
        ),
      90000
    );
    let verifyingCallback = false;
    try {
      // No await before auth: window.open runs within this real click gesture.
      window.Telegram.Login.auth(
        {
          client_id: ready.clientId,
          scope: ["profile"],
          nonce: ready.nonce,
          lang: "id",
        },
        (result) => {
          if (attempt.current !== current || !mounted.current) return;
          if (verifyingCallback) return;
          verifyingCallback = true;
          clearTimeout(timer.current);
          if (
            !result ||
            typeof result.id_token !== "string" ||
            !result.id_token ||
            result.error
          ) {
            cancel();
            return;
          }
          setVerifying(true);
          setMessage("Memverifikasi akun…");
          void finishLogin(result.id_token, ready.challenge)
            .then(() => {
              if (mounted.current && attempt.current === current)
                location.replace(destination());
            })
            .catch(() => {
              if (mounted.current && attempt.current === current)
                cancel(
                  "Tidak bisa masuk atau sesi berakhir. Pastikan Admin sudah menyetujui akun Anda."
                );
            });
        }
      );
    } catch {
      cancel(
        "Jendela Telegram tidak bisa dibuka. Izinkan pop-up lalu coba lagi."
      );
    }
  }
  return (
    <Card className="p-0">
      <CardContent className="grid p-0 md:h-148 md:grid-cols-2">
        <div className="bg-muted relative hidden md:block">
          <img
            src="/login-sales-visit.webp"
            alt=""
            width={1122}
            height={1402}
            loading="lazy"
            className="absolute inset-0 size-full object-cover object-[center_38%]"
          />
        </div>
        <div className="flex min-w-0 flex-col justify-center-safe gap-6 p-6 md:min-h-0 md:overflow-y-auto md:p-8">
          <CardHeader className="gap-2 px-0 text-center">
            <CardTitle className="text-2xl font-bold">
              <h1>Masuk ke Sales Visit</h1>
            </CardTitle>
            <CardDescription className="text-balance">
              Gunakan akun Telegram yang sudah disetujui Admin.
            </CardDescription>
          </CardHeader>
          <div className="flex flex-col gap-2">
            {sessionStorage.getItem("sales-visit.session-ended") && (
              <p
                role="status"
                className="text-muted-foreground text-center text-sm"
              >
                Sesi Anda berakhir. Masuk kembali untuk melanjutkan.
              </p>
            )}
            <Button
              size="lg"
              disabled={preparing || busy || demoBusy}
              onClick={ready ? open : () => void prepare()}
            >
              {preparing
                ? "Memuat…"
                : verifying
                  ? "Memverifikasi akun…"
                  : busy
                    ? "Menunggu Telegram…"
                    : "Masuk dengan Telegram"}
            </Button>
            <p
              role="status"
              className="text-muted-foreground min-h-10 text-center text-sm text-pretty"
            >
              {message}
            </p>
            {busy ? (
              <Button
                variant="outline"
                disabled={verifying}
                onClick={() => cancel()}
              >
                Batal
              </Button>
            ) : !preparing && !ready && message ? (
              <Button
                variant="outline"
                disabled={demoBusy}
                onClick={() => void prepare()}
              >
                Coba lagi
              </Button>
            ) : null}
          </div>
          <DemoLogin
            disabled={preparing || busy || demoBusy}
            onLogin={loginDemo}
          />
        </div>
      </CardContent>
    </Card>
  );
}
