#!/usr/bin/env bash
# Publica el dashboard estático (dist/) en el prefijo app/ del bucket y renueva
# la caché de CloudFront en /app/*. Los assets con hash (assets/) se cachean un
# año; index.html y los demás archivos, cinco minutos. Se sube primero lo nuevo
# y al final se borran los assets viejos, para no servir páginas a medias.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${APP_BUCKET:?Falta APP_BUCKET (bucket donde vive el prefijo app/)}"
: "${APP_DISTRIBUTION_ID:?Falta APP_DISTRIBUTION_ID (distribución del origen del api)}"
[[ "$APP_BUCKET" =~ ^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$ ]] || { echo "APP_BUCKET inválido" >&2; exit 1; }
[[ "$APP_DISTRIBUTION_ID" =~ ^[A-Z0-9]{8,20}$ ]] || { echo "APP_DISTRIBUTION_ID inválido" >&2; exit 1; }
dist=dist
[[ -f "$dist/index.html" ]] || { echo "Falta $dist/index.html: corre pnpm build" >&2; exit 1; }

target="s3://$APP_BUCKET/app"
aws s3 sync "$dist/assets" "$target/assets" --only-show-errors \
  --cache-control "public,max-age=31536000,immutable"
aws s3 sync "$dist" "$target" --only-show-errors --delete --exclude "assets/*" \
  --cache-control "public,max-age=300"
aws s3 sync "$dist/assets" "$target/assets" --only-show-errors --delete \
  --cache-control "public,max-age=31536000,immutable"
aws cloudfront create-invalidation --distribution-id "$APP_DISTRIBUTION_ID" \
  --paths "/app/*" --query 'Invalidation.Id' --output text
