// Melhorias do "assinar vários": aviso de outros documentos no convite do MDSign (otherPending +
// signatureEmail) e regra do lembrete agrupado pelo SignDoc (splitReminders).
// Banco e SignDoc simulados (fake_backend.ts); o código real roda sem alteração.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { installFakeBackend } from "./fake_backend.ts";

Deno.env.set("SIGNDOC_API_KEY", Deno.env.get("SIGNDOC_API_KEY") || "teste");
const { otherPending } = await import("../functions/_shared/notifications.ts");
const { signatureEmail } = await import("../functions/_shared/email.ts");
const { splitReminders } = await import("../functions/_shared/reminder-groups.ts");

Deno.test("convite: avisa quantos outros documentos da organização esperam pela pessoa", () => {
  const base = {
    kind: "signature_requested" as const,
    locale: "pt",
    role: "signer",
    name: "Bia Souza",
    senderName: "Caio",
    orgName: "Cardosos",
    docName: "Contrato",
    link: "https://mdsign.test/s/x",
  };
  const two = signatureEmail({ ...base, others: 2 });
  assert(two.html.includes("Você tem mais 2 documentos de Cardosos esperando por você."));
  assert(two.text.includes("Você tem mais 2 documentos de Cardosos esperando por você."));
  assert(signatureEmail({ ...base, others: 1 }).text.includes("mais 1 documento de Cardosos"));
  const none = signatureEmail({ ...base, others: 0 });
  assert(!none.text.includes("esperando por você."));
});

Deno.test("outros pendentes: só da mesma organização, pendentes e com o e-mail exato", async () => {
  const doc = (id: string, org: string, status = "pending") => ({
    id,
    organization_id: org,
    status,
    deleted_at: null,
  });
  const p = (document_id: string, email: string, status = "pending") => ({
    document_id,
    email,
    status,
  });
  const fake = installFakeBackend({
    tables: {
      documents: [
        doc("atual", "org-1"),
        doc("d2", "org-1"),
        doc("d3", "org-1"),
        doc("outra-org", "org-2"),
        doc("concluido", "org-1", "concluded"),
        doc("parecido", "org-1"),
      ],
      document_participants: [
        p("atual", "bia@ex.com"),
        p("d2", "Bia@Ex.com"),
        p("d3", "bia@ex.com"),
        p("outra-org", "bia@ex.com"),
        p("concluido", "bia@ex.com"),
        p("parecido", "biaXex.com".replace("X", "@").replace("@ex.com", "@exxcom")),
        p("d2", "bia@ex.com", "completed"),
      ],
    },
  });
  try {
    assertEquals(await otherPending("bia@ex.com", "org-1", "atual"), 2);
    assertEquals(await otherPending("ninguem@ex.com", "org-1", "atual"), 0);
  } finally {
    fake.restore();
  }
});

Deno.test("lembretes: 2+ da mesma pessoa e organização viram um grupo; o resto, individual", () => {
  const d = (org: string, email: string, own = false) => ({
    doc: { organization_id: org, own_email: own },
    p: { email },
  });
  const due = [
    d("org-1", "bia@ex.com"),
    d("org-1", "Bia@Ex.com "),
    d("org-1", "caio@ex.com"),
    d("org-2", "bia@ex.com"),
    d("org-1", "bia@ex.com", true),
  ];
  const on = splitReminders(due, true);
  assertEquals(on.groups.length, 1);
  assertEquals(on.groups[0]!.email, "bia@ex.com");
  assertEquals(on.groups[0]!.items.length, 2);
  assertEquals(on.individual.length, 3, "caio, a outra organização e o de e-mail próprio");
  const off = splitReminders(due, false);
  assertEquals(off.groups.length, 0);
  assertEquals(off.individual.length, 5);
});
