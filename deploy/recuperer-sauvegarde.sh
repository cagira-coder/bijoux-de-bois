#!/bin/bash
# À lancer depuis le PC : copie la dernière sauvegarde du VPS dans Documents/sauvegardes-boutique.
# L'archive contient des données clients et les clés du site : ne la mettez ni sur Git ni en partage.
set -euo pipefail
DEST="$HOME/Documents/sauvegardes-boutique"
mkdir -p "$DEST"
FICHIER="$DEST/boutique-$(date +%F).tar.gz"
ssh ubuntu@152.228.131.140 'cd ~/sauvegardes-boutique && tar -czf - "$(ls -1d 20??-??-?? | tail -1)"' > "$FICHIER.tmp"
tar -tzf "$FICHIER.tmp" > /dev/null
mv "$FICHIER.tmp" "$FICHIER"
echo "Copie enregistrée : $FICHIER ($(du -h "$FICHIER" | cut -f1))"
