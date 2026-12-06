import { describe, expect, it } from "vitest";

import { pendingQueue } from "@/app/documents";

type D = { id: string; role?: "signer" | "approver" | "witness" };

describe("Assinar todos", () => {
  it("só o que espera por mim, assinaturas antes de aprovações, na ordem da lista", () => {
    const docs: D[] = [
      { id: "a", role: "approver" },
      { id: "b", role: "signer" },
      { id: "c" },
      { id: "d", role: "witness" },
      { id: "e", role: "approver" },
    ];
    const q = pendingQueue(docs, (d) => (d.role ? { role: d.role } : undefined));
    expect(q.map((d) => d.id)).toEqual(["b", "d", "a", "e"]);
  });

  it("o que pede certificado digital vai para o fim, para usar o token em sequência", () => {
    type C = { id: string; role: "signer" | "approver"; auth_level?: string };
    const docs: C[] = [
      { id: "cert1", role: "signer", auth_level: "qualified" },
      { id: "apr", role: "approver" },
      { id: "sms", role: "signer", auth_level: "reinforced" },
      { id: "cert2", role: "signer", auth_level: "qualified" },
    ];
    const q = pendingQueue(docs, (d) => d);
    expect(q.map((d) => d.id)).toEqual(["sms", "apr", "cert1", "cert2"]);
  });

  it("sem pendências, fila vazia", () => {
    expect(pendingQueue([{ id: "x" }] as D[], () => undefined)).toEqual([]);
  });
});
