// Lembrete agrupado: quem tem 2+ lembretes vencidos da mesma organização, em documentos com
// convite pelo SignDoc (sem e-mail próprio), recebe um único e-mail do SignDoc (notify-pending).
// O resto segue pelo lembrete individual de sempre.

export type DueReminder = {
  doc: { organization_id: string; own_email: boolean };
  p: { email: string };
};

export function splitReminders<T extends DueReminder>(due: T[], grouping: boolean) {
  if (!grouping) return { groups: [] as { email: string; items: T[] }[], individual: due };
  const individual: T[] = [];
  const byKey = new Map<string, { email: string; items: T[] }>();
  for (const d of due) {
    if (d.doc.own_email) {
      individual.push(d);
      continue;
    }
    const email = d.p.email.trim().toLowerCase();
    const key = `${d.doc.organization_id}|${email}`;
    const g = byKey.get(key) ?? { email, items: [] };
    g.items.push(d);
    byKey.set(key, g);
  }
  const groups: { email: string; items: T[] }[] = [];
  for (const g of byKey.values()) {
    if (g.items.length >= 2) groups.push(g);
    else individual.push(...g.items);
  }
  return { groups, individual };
}
