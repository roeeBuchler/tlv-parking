# opens pages in the simulator's Safari one after the other and prints a picture of each
V="$1"; shift
U=$(xcrun simctl list devices available | sed -n "/-- iOS ${V//./\\.}/,/^-- /p" | grep -E "iPhone 1[67]" | head -1 | grep -oE "[0-9A-F]{8}-[0-9A-F-]{27}")
xcrun simctl boot $U; xcrun simctl bootstatus $U -b | tail -1; sleep 10
xcrun simctl list devices | grep $U
for x in "$@"; do n=${x%%|*}; u=${x#*|}; case $u in http*) ;; *) u="http://localhost:8080/$u";; esac
  xcrun simctl terminate $U com.apple.mobilesafari 2>/dev/null; sleep 2
  xcrun simctl openurl $U "$u"; for t in 1 2; do sleep 14; xcrun simctl io $U screenshot /tmp/s.png >/dev/null 2>&1; sips -Z 900 -s format jpeg -s formatOptions 50 /tmp/s.png --out /tmp/s.jpg >/dev/null; echo "SHOT shots/$TAG-$n-$t.jpg $(base64 -i /tmp/s.jpg | tr -d '\n')"; done
done
xcrun simctl spawn $U log show --last 12m --style compact --predicate 'process CONTAINS "WebKit" OR process == "MobileSafari"' 2>/dev/null | grep -i -E "terminat|crash|jetsam|exceeded|memory limit|GPUProcess.*(exit|died)" | cut -c1-260 | sort | uniq -c | sort -rn | head -30
ls -t ~/Library/Logs/DiagnosticReports 2>/dev/null | head
for f in $(ls -t ~/Library/Logs/DiagnosticReports/com.apple.WebKit* 2>/dev/null | head -2); do echo "== $f"; python3 - "$f" <<'P'
import sys,json
t=open(sys.argv[1]).read(); h,b=t.split("\n",1); d=json.loads(b); print(d.get("procName"),d.get("exception"),d.get("termination"),d.get("asi"))
th=[x for x in d["threads"] if x.get("triggered")][0]; im=d["usedImages"]
for f in th["frames"][:25]: print(im[f["imageIndex"]].get("name"),f.get("symbol"))
P
done
