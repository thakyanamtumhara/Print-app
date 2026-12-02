#!/bin/sh
# Adds "Send to Godam Printer" to the PDF ▾ menu of every Mac print dialog.
# Also adds the printer "Godam Printer (internet)" to every print dialog (Chrome's Destination list too).
#   sh install.sh            install / update
#   sh install.sh --remove   take both away again (the device key in ~/.print-godam is kept)
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
DIR="$HOME/.print-godam"
SVC="$HOME/Library/PDF Services/Send to Godam Printer"
PLIST="$HOME/Library/LaunchAgents/com.ketu.godamprint.plist"
Q=Godam_Printer_internet
if [ "$1" = "--remove" ]; then
  rm -f "$SVC"
  lpadmin -x "$Q" 2>/dev/null || true
  launchctl unload -w "$PLIST" 2>/dev/null || true
  rm -f "$PLIST"
  echo "removed"; exit 0
fi
NODE="$(command -v node || echo /usr/local/bin/node)"
mkdir -p "$DIR" "$HOME/Library/PDF Services"
chmod 700 "$DIR"
cp "$HERE/send.js" "$HERE/listen.js" "$HERE/godam.ppd" "$DIR/"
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
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.ketu.godamprint</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$DIR/listen.js</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardErrorPath</key><string>$DIR/listen.err</string>
</dict></plist>
PL
launchctl unload "$PLIST" 2>/dev/null || true
launchctl load -w "$PLIST"
lpadmin -p "$Q" -E -v socket://127.0.0.1:9101 -P "$DIR/godam.ppd" -D "Godam Printer (internet)" -L "Prints at the godam from any Wi-Fi" -o printer-is-shared=false 2>/dev/null
echo "printer: Godam Printer (internet)"
[ -s "$DIR/key" ] && echo "this Mac is connected" || echo "connect once: node $DIR/send.js --pair <code from track.sale91.com/print/pair>"
