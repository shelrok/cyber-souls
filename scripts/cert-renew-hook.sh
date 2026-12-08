#!/usr/bin/env bash
# Certbot deploy hook: refresh the TLS secret used by the Istio ingress gateway.
# Install as: /etc/letsencrypt/renewal-hooks/deploy/cyber-souls-tls.sh
set -euo pipefail

DOMAIN="${DOMAIN:-cyber-souls.95.165.105.224.nip.io}"
SECRET="${SECRET:-cyber-souls-tls}"
NAMESPACE="${NAMESPACE:-istio-system}"
LIVE="/etc/letsencrypt/live/${DOMAIN}"

if [[ ! -f "${LIVE}/fullchain.pem" || ! -f "${LIVE}/privkey.pem" ]]; then
  echo "certificate not found in ${LIVE}" >&2
  exit 1
fi

kubectl -n "${NAMESPACE}" create secret tls "${SECRET}" \
  --cert="${LIVE}/fullchain.pem" \
  --key="${LIVE}/privkey.pem" \
  --dry-run=client -o yaml | kubectl apply -f -

echo "Updated ${NAMESPACE}/${SECRET} from ${LIVE}"
