#!/usr/bin/env bash
# local CA and cert for healthcare.local, lab only
set -euo pipefail

DOMAIN="${1:-healthcare.local}"
OUT="$(dirname "$0")/out"
mkdir -p "$OUT"
cd "$OUT"

echo "[*] Generating local CA..."
openssl genrsa -out ca.key 4096
openssl req -x509 -new -nodes -key ca.key -sha256 -days 3650 \
  -subj "/C=MY/O=NCHA/CN=Healthcare Local CA" -out ca.crt

echo "[*] Generating server key + CSR for ${DOMAIN}..."
openssl genrsa -out "${DOMAIN}.key" 2048
openssl req -new -key "${DOMAIN}.key" \
  -subj "/C=MY/O=NCHA/CN=${DOMAIN}" -out "${DOMAIN}.csr"

cat > "${DOMAIN}.ext" <<EOF
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = @alt_names
[alt_names]
DNS.1 = ${DOMAIN}
EOF

echo "[*] Signing server cert with local CA..."
openssl x509 -req -in "${DOMAIN}.csr" -CA ca.crt -CAkey ca.key -CAcreateserial \
  -out "${DOMAIN}.crt" -days 825 -sha256 -extfile "${DOMAIN}.ext"

chmod 600 "${DOMAIN}.key" ca.key
rm -f "${DOMAIN}.csr" "${DOMAIN}.ext"
echo "[+] Done. Certs in ${OUT}/"
echo "    Import ca.crt into your trust store to kill the browser warnings."
