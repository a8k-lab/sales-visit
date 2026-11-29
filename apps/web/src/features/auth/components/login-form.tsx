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
  const [preparing, setPreparing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [ready, setReady] = useState<Ready | null>(null);
  const [busy, setBusy] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [message, setMessage] = useState("");
  const attempt = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const mounted = useRef(false);
  const preparingRef = useRef(false);
  // Shared synchronous guard: neither login method may start while the other is pending.
  const busyRef = useRef(false);
  async function prepare() {
    if (preparingRef.current || busyRef.current) return;
    preparingRef.current = true;
    const current = ++attempt.current;
    setPreparing(true);
    setReady(null);
    setMessage("Menyiapkan login…");
    try {
      const [config, challenge] = await Promise.all([
        api<{ clientId: number }>("/auth/config"),
        api<Omit<Ready, "clientId">>("/auth/challenge", { method: "POST" }),
        loadSdk(),
      ]);
      if (!mounted.current || attempt.current !== current) return;
      setReady({ ...challenge, clientId: config.clientId });
      setMessage(
        "Telegram siap. Pilih Masuk dengan Telegram untuk melanjutkan."
      );
    } catch {
      if (mounted.current && attempt.current === current)
        setMessage("Login tidak tersedia. Periksa koneksi lalu coba lagi.");
    } finally {
      if (mounted.current && attempt.current === current) {
        preparingRef.current = false;
        setPreparing(false);
      }
    }
  }
  useEffect(() => {
    mounted.current = true;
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
        setMessage(
          "Persiapan login kedaluwarsa. Pilih Coba lagi untuk melanjutkan."
        );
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
          "Login demo ditolak. Periksa koneksi dan status akun lalu coba lagi."
        );
      }
    }
  }
  function cancel(text = "Login dibatalkan. Silakan coba lagi.") {
    attempt.current++;
    clearTimeout(timer.current);
    window.Telegram?.Login.close();
    busyRef.current = false;
    setBusy(false);
    setVerifying(false);
    setReady(null);
    setMessage(text);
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
      setMessage(
        "Persiapan login kedaluwarsa. Pilih Coba lagi untuk melanjutkan."
      );
      return;
    }
    const current = ++attempt.current;
    busyRef.current = true;
    setBusy(true);
    setMessage(
      "Selesaikan login di jendela Telegram. Jika tidak muncul, izinkan popup."
    );
    timer.current = window.setTimeout(
      () =>
        cancel(
          "Login kehabisan waktu atau popup diblokir. Izinkan popup lalu coba lagi."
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
                  "Login ditolak atau sesi berakhir. Pastikan akun telah disetujui Admin."
                );
            });
        }
      );
    } catch {
      cancel("Popup tidak dapat dibuka. Izinkan popup lalu coba lagi.");
    }
  }
  return (
    <Card>
      <CardHeader className="text-center">
        <CardTitle className="text-xl">
          <h1>Selamat datang kembali</h1>
        </CardTitle>
        <CardDescription>
          Masuk dengan akun Telegram yang telah disetujui Admin.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {sessionStorage.getItem("sales-visit.session-ended") && (
          <p
            role="status"
            className="text-muted-foreground text-center text-sm"
          >
            Sesi Anda telah berakhir. Silakan masuk kembali.
          </p>
        )}
        <Button
          disabled={preparing || busy || demoBusy}
          onClick={ready ? open : () => void prepare()}
        >
          {preparing
            ? "Menyiapkan login…"
            : verifying
              ? "Memverifikasi akun…"
              : busy
                ? "Menunggu Telegram…"
                : ready
                  ? "Masuk dengan Telegram"
                  : "Siapkan Login Telegram"}
        </Button>
        <p
          role="status"
          aria-live="polite"
          className="text-muted-foreground text-center text-sm"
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
        <DemoLogin
          disabled={preparing || busy || demoBusy}
          onLogin={loginDemo}
        />
        <p className="text-muted-foreground text-center text-xs">
          Pemantauan operasional sesuai role akun. Pelaporan Web belum tersedia.
        </p>
      </CardContent>
    </Card>
  );
}
