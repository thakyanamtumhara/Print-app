#!/bin/sh
# Adds "Send to Godam Printer" to the PDF ▾ menu of every Mac print dialog.
#   sh install.sh            install / update
#   sh install.sh --remove   take it away again (the device key in ~/.print-godam is kept)
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
DIR="$HOME/.print-godam"
SVC="$HOME/Library/PDF Services/Send to Godam Printer"
if [ "$1" = "--remove" ]; then rm -f "$SVC"; echo "removed"; exit 0; fi
NODE="$(command -v node || echo /usr/local/bin/node)"
mkdir -p "$DIR" "$HOME/Library/PDF Services"
chmod 700 "$DIR"
cp "$HERE/send.js" "$DIR/send.js"
cat > "$SVC" <<EOF
#!/bin/sh
# macOS passes: title, options, path of the PDF it made
F="\$3"; T="\$1"
C="$DIR/job-\$\$.pdf"
cp "\$F" "\$C" 2>/dev/null || C="\$F"
( "$NODE" "$DIR/send.js" "\$C" "\$T"; rm -f "$DIR"/job-\$\$.pdf ) >/dev/null 2>&1 &
exit 0
EOF
chmod 755 "$SVC"
echo "installed: $SVC"
[ -s "$DIR/key" ] && echo "this Mac is connected" || echo "connect once: node $DIR/send.js --pair <code from track.sale91.com/print/pair>"
