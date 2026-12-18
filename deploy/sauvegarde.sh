#!/bin/bash
# Sauvegarde nocturne de la boutique (données et photos), 30 jours conservés.
# Les fichiers inchangés sont liés d'un jour à l'autre : ils ne prennent pas de place en plus.
set -euo pipefail
umask 077
SRC=/var/www/boutique
DEST=/home/ubuntu/sauvegardes-boutique
JOUR=$(date +%F)
mkdir -p "$DEST"
chmod 700 "$DEST"
DERNIER=$(ls -1d "$DEST"/20??-??-?? 2>/dev/null | grep -v "/$JOUR$" | tail -1 || true)
rsync -a --delete ${DERNIER:+--link-dest="$DERNIER"} --relative "$SRC/./data" "$SRC/./public/images/products" "$SRC/./.env" "$DEST/$JOUR/"
touch "$DEST/$JOUR"
ls -1d "$DEST"/20??-??-?? | head -n -30 | xargs -r rm -rf
echo "$(date '+%F %T') sauvegarde OK : $DEST/$JOUR"
