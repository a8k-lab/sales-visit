import { useRouter } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";

export function OperationalPending() {
  return (
    <p role="status" className="text-muted-foreground p-6">
      Memuat data…
    </p>
  );
}
export function OperationalError() {
  const router = useRouter();
  return (
    <Empty>
      <EmptyHeader role="alert">
        <EmptyTitle>Data tidak bisa dimuat</EmptyTitle>
        <EmptyDescription>
          Periksa koneksi lalu coba lagi. Jika sesi berakhir, masuk kembali.
        </EmptyDescription>
      </EmptyHeader>
      <Button onClick={() => void router.invalidate()}>Coba lagi</Button>
    </Empty>
  );
}
