#!/usr/bin/env bash
# Grava UM segredo das funções no projeto ligado, sem mostrar o valor na tela nem no histórico.
# Para os segredos que não têm script próprio (SIGNDOC_ADMIN_API_KEY, SIGNDOC_WEBHOOK_TOKEN,
# ASAAS_API_KEY, ASAAS_WEBHOOK_TOKEN...).
# Uso: bash scripts/set-secret.sh NOME_DO_SEGREDO
#      bash scripts/set-secret.sh NOME_DO_SEGREDO --gerar   (gera um valor aleatório e grava)
set -euo pipefail
cd "$(dirname "$0")/.."

NAME="${1:-}"
if [[ ! "$NAME" =~ ^[A-Z][A-Z0-9_]+$ ]]; then
  echo "Uso: bash scripts/set-secret.sh NOME_DO_SEGREDO [--gerar]"; exit 1
fi

REF="$(cat supabase/.temp/project-ref 2>/dev/null || true)"
echo "Projeto ligado: ${REF:-desconhecido}"

if [[ "${2:-}" == "--gerar" ]]; then
  VALUE="$(openssl rand -hex 32)"
  echo "Valor gerado (não aparece na tela). Depois de gravar, ele fica na área de transferência"
  echo "para você colar no outro serviço (por exemplo, o token do webhook no SignDoc)."
else
  read -r -s -p "Cole o valor de $NAME e tecle Enter: " VALUE; echo
fi
[[ -n "$VALUE" ]] || { echo "Valor vazio: nada foi gravado."; exit 1; }

TMP_DIR="$(mktemp -d)"; chmod 700 "$TMP_DIR"; trap 'rm -rf "$TMP_DIR"' EXIT
printf '%s=%s\n' "$NAME" "$VALUE" > "$TMP_DIR/secret.env"
npx supabase secrets set --yes --env-file "$TMP_DIR/secret.env" >/dev/null

if [[ "${2:-}" == "--gerar" ]]; then
  printf '%s' "$VALUE" | pbcopy 2>/dev/null && echo "Valor copiado para a área de transferência."
fi
unset VALUE
echo "$NAME gravado no projeto ${REF:-ligado}."
