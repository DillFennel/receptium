#!/bin/sh
# Install as a root-owned Certbot deploy hook on the Receptium VM.
set -eu
[ "${RENEWED_LINEAGE:-}" = /etc/letsencrypt/live/153.51.177.50 ] || exit 0
dir=/etc/receptium/tls
install -d -m 700 "$dir"
tmp=$(mktemp -d "$dir/.renew.XXXXXX")
trap 'rm -f "$tmp/fullchain.pem" "$tmp/privkey.pem"; rmdir "$tmp"' EXIT
install -m 644 "$RENEWED_LINEAGE/fullchain.pem" "$tmp/fullchain.pem"
install -m 600 "$RENEWED_LINEAGE/privkey.pem" "$tmp/privkey.pem"
openssl x509 -in "$tmp/fullchain.pem" -checkend 0 -noout
cert_key=$(openssl x509 -in "$tmp/fullchain.pem" -pubkey -noout)
key=$(openssl pkey -in "$tmp/privkey.pem" -pubout)
[ "$key" = "$cert_key" ] || exit 1
mv "$tmp/privkey.pem" "$dir/privkey.pem"
mv "$tmp/fullchain.pem" "$dir/fullchain.pem"
docker exec receptium-nginx-1 nginx -t
docker exec receptium-nginx-1 nginx -s reload
