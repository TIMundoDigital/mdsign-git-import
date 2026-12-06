import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { documentAction } from "../api";
import type { DocumentRow } from "../documents";
import { errorText } from "../errors";
import { useAppI18n } from "../i18n";
import { SigningFrame } from "./signing-frame";

/**
 * Assinar/aprovar em lote, com segurança: o motor não permite assinar no lugar de ninguém
 * nem em lote pela API. Então abrimos a cerimônia de cada documento, uma após a outra — cada
 * assinatura continua individual, com a autenticação exigida, e é registrada por documento.
 * No fim, o resumo separa concluídos, pulados e com erro, e os pulados podem ser retomados.
 */
type Outcome = "done" | "skipped" | "failed";

export function SigningQueue({
  docs,
  onClose,
  isCertificate = () => false,
}: {
  docs: DocumentRow[];
  onClose: () => void;
  /** O documento pede certificado digital (a fila avisa para ter o token à mão). */
  isCertificate?: (d: DocumentRow) => boolean;
}) {
  const { t, f } = useAppI18n();
  const q = t.documents.batch;
  const [list, setList] = useState(docs);
  const [index, setIndex] = useState(0);
  const [embedUrl, setEmbedUrl] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Record<string, Outcome>>({});
  const doc = list[index];

  const next = (o: Outcome) => {
    if (doc) setOutcome((m) => ({ ...m, [doc.id]: o }));
    setIndex((i) => i + 1);
  };

  useEffect(() => {
    if (!doc) return;
    setEmbedUrl(null);
    documentAction<{ embedUrl: string }>(doc.id, "sign-url")
      .then((r) => setEmbedUrl(r.embedUrl))
      .catch((e) => {
        toast.error(`${doc.name}: ${errorText(t, e)}`);
        setOutcome((m) => ({ ...m, [doc.id]: "failed" }));
        setIndex((i) => i + 1);
      });
  }, [doc, t]);

  const finished = !doc;
  const count = (o: Outcome) => Object.values(outcome).filter((v) => v === o).length;
  const skipped = docs.filter((d) => outcome[d.id] === "skipped");
  const certificate = doc ? isCertificate(doc) : false;
  // Primeiro documento com certificado depois de outros sem: avisa a troca de forma de assinar.
  const firstCertificate = certificate && index > 0 && !isCertificate(list[index - 1]!);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94svh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            {finished
              ? q.queueDone
              : f(q.queueTitle, { n: String(index + 1), total: String(list.length) })}
          </DialogTitle>
          <DialogDescription>
            {finished
              ? f(q.queueResult, {
                  done: String(count("done")),
                  skipped: String(count("skipped")),
                  failed: String(count("failed")),
                })
              : doc.name}
          </DialogDescription>
        </DialogHeader>
        {list.length > 1 && (
          <div className="grid gap-1.5">
            <div
              className="h-1.5 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label={q.queueProgress}
              aria-valuemin={0}
              aria-valuemax={list.length}
              aria-valuenow={Math.min(index, list.length)}
            >
              <div
                className="h-full rounded-full bg-brand transition-all"
                style={{ width: `${(Math.min(index, list.length) / list.length) * 100}%` }}
              />
            </div>
            {!finished && <p className="text-xs text-muted-foreground">{q.queueAuto}</p>}
          </div>
        )}
        {certificate && (
          <p
            className="rounded-lg border border-brand/30 bg-brand-soft/60 p-2.5 text-sm"
            role="note"
          >
            {firstCertificate ? q.queueCertificateStart : q.queueCertificate}
          </p>
        )}
        {!finished &&
          (embedUrl ? (
            <SigningFrame
              key={doc.id}
              embedUrl={embedUrl}
              onSigned={() => {
                void documentAction(doc.id, "sync").catch(() => undefined);
                next("done");
              }}
              onError={() => toast.error(t.errors["widget"] ?? t.common.genericError)}
            />
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              {t.common.loading}
            </p>
          ))}
        <div className="flex flex-wrap justify-end gap-2">
          {!finished && (
            <Button variant="outline" onClick={() => next("skipped")}>
              {q.skip}
            </Button>
          )}
          {finished && skipped.length > 0 && (
            <Button
              variant="outline"
              onClick={() => {
                setList(skipped);
                setIndex(0);
              }}
            >
              {f(q.queueRetrySkipped, { n: String(skipped.length) })}
            </Button>
          )}
          <Button
            className={finished ? "bg-brand hover:bg-brand-strong" : ""}
            variant={finished ? "default" : "ghost"}
            onClick={onClose}
          >
            {finished ? t.common.close : q.stop}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Rejeitar (quem está com a vez) ou cancelar (quem enviou) em lote: um motivo para todos; cada
 * recusa/cancelamento é feito e registrado por documento, um de cada vez, mostrando o progresso.
 */
/** Tamanho mínimo da justificativa do cancelamento (o servidor confere o mesmo). */
export const CANCEL_REASON_MIN = 5;

export function ReasonDialog({
  mode,
  docs,
  onClose,
  onDone,
}: {
  mode: "refuse" | "cancel";
  docs: DocumentRow[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { t, f } = useAppI18n();
  const b = t.documents.batch;
  const [reason, setReason] = useState("");
  // Recusa em lote: devolver para correção (padrão) ou rejeitar definitivamente, como na
  // recusa de um documento só (antes o lote nunca permitia rejeitar).
  const [kind, setKind] = useState<"return" | "reject">("return");
  const [sure, setSure] = useState(false);
  const d = t.documents.decision;
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  // Rejeitar exige motivo; cancelar exige justificativa (pedido de 18/11/2026).
  const minReason = mode === "refuse" ? 3 : CANCEL_REASON_MIN;

  async function run() {
    setBusy(true);
    let ok = 0;
    for (const [i, doc] of docs.entries()) {
      setProgress(i + 1);
      try {
        await documentAction(doc.id, mode, {
          reason: reason.trim(),
          ...(mode === "refuse" ? { kind } : {}),
        });
        ok++;
      } catch (e) {
        toast.error(`${doc.name}: ${errorText(t, e)}`);
      }
    }
    setBusy(false);
    if (ok) toast.success(f(mode === "refuse" ? b.refused : b.canceled, { n: String(ok) }));
    onDone();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {f(mode === "refuse" ? b.refuseTitle : b.cancelTitle, { n: String(docs.length) })}
          </DialogTitle>
          <DialogDescription>{mode === "refuse" ? b.refuseHint : b.cancelHint}</DialogDescription>
        </DialogHeader>
        {mode === "cancel" && (
          <ul className="grid max-h-36 gap-1 overflow-y-auto rounded-lg bg-muted/40 p-2 text-sm">
            {docs.map((d) => (
              <li key={d.id} className="truncate">
                {d.name}
              </li>
            ))}
          </ul>
        )}
        {mode === "refuse" && (
          <fieldset className="grid gap-1.5 text-sm" disabled={busy}>
            {(["return", "reject"] as const).map((k) => (
              <label key={k} className="flex items-start gap-2">
                <input
                  type="radio"
                  name="batch-refusal-kind"
                  checked={kind === k}
                  onChange={() => {
                    setKind(k);
                    setSure(false);
                  }}
                  className="mt-0.5 size-4 accent-[var(--color-brand)]"
                />
                <span>
                  <span className="font-medium">
                    {k === "reject" ? d.rejectTitle : d.returnTitle}
                  </span>
                  <span className="block text-muted-foreground">
                    {k === "reject" ? d.rejectHint : d.returnHint}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">{mode === "refuse" ? b.reason : b.cancelReason}</span>
          <Textarea
            value={reason}
            maxLength={400}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            disabled={busy}
          />
        </label>
        {mode === "refuse" && kind === "reject" && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={sure}
              disabled={busy}
              onChange={(e) => setSure(e.target.checked)}
              className="mt-0.5 size-4 accent-[var(--color-destructive)]"
            />
            {d.rejectConfirm}
          </label>
        )}
        {busy && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            {f(b.progress, { n: String(progress), total: String(docs.length) })}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {mode === "cancel" ? b.keep : t.common.cancel}
          </Button>
          <Button
            variant="destructive"
            onClick={() => void run()}
            disabled={
              busy ||
              reason.trim().length < minReason ||
              (mode === "refuse" && kind === "reject" && !sure)
            }
          >
            {busy && <Loader2 className="animate-spin" aria-hidden />}
            {mode === "refuse" ? b.refuseConfirm : f(b.cancelConfirm, { n: String(docs.length) })}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
