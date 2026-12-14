#!/usr/bin/env bash
set -euo pipefail
root="$(git rev-parse --show-toplevel)"
fixture="$root/.github/fixtures/update-installer"
out="$RUNNER_TEMP/bevans-installer-fixture"
mkdir -p "$out"
gradle -p "$fixture" --no-daemon --max-workers=2 --no-build-cache :app:assembleDebug -PfixtureVersion=1
cp "$fixture/app/build/outputs/apk/debug/app-debug.apk" "$out/v1.apk"
gradle -p "$fixture" --no-daemon --max-workers=2 --no-build-cache :app:assembleDebug -PfixtureVersion=2
cp "$fixture/app/build/outputs/apk/debug/app-debug.apk" "$out/v2.apk"
# Only the disposable emulator: first installation uses adb; the update MUST use PackageInstaller's UI.
adb wait-for-device
if adb shell pm list packages com.bevans.app | grep -q 'package:com.bevans.app'; then echo "Unexpected preexisting package"; exit 1; fi
adb install "$out/v1.apk"
adb shell am start -n com.bevans.app/expo.modules.bevansupdates.FixtureActivity
adb shell run-as com.bevans.app mkdir -p files
adb shell -T 'run-as com.bevans.app sh -c "cat > files/update.apk"' < "$out/v2.apk"
# Verify the input before invoking the system installer.
test "$(sha256sum "$out/v2.apk" | cut -d' ' -f1)" = "$(adb shell run-as com.bevans.app sha256sum files/update.apk | tr -d '\r' | cut -d' ' -f1)"
tap_text(){
  python3 - "$@" <<'PY'
import subprocess,sys,time,re,xml.etree.ElementTree as ET
labels=[x.casefold() for x in sys.argv[1:]]
for _ in range(40):
    subprocess.run(['adb','shell','uiautomator','dump','/sdcard/window.xml'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try: raw=subprocess.check_output(['adb','shell','cat','/sdcard/window.xml'],text=True,stderr=subprocess.DEVNULL)
    except subprocess.CalledProcessError: time.sleep(1);continue
    try: root=ET.fromstring(raw)
    except ET.ParseError: time.sleep(1);continue
    for n in root.iter('node'):
        if n.get('text','').casefold() in labels or n.get('content-desc','').casefold() in labels:
            x1,y1,x2,y2=map(int,re.findall(r'\d+',n.get('bounds','')))
            subprocess.check_call(['adb','shell','input','tap',str((x1+x2)//2),str((y1+y2)//2)])
            sys.exit(0)
    time.sleep(1)
raise SystemExit('Expected UI control not found: '+str(labels))
PY
}
wait_ui(){
  local expected="$1"
  for i in $(seq 1 40); do
    adb shell uiautomator dump /sdcard/window.xml >/dev/null 2>&1 || true
    if adb shell cat /sdcard/window.xml | grep -Fq "$expected"; then return; fi
    sleep 1
  done
  echo "UI did not reach $expected"; exit 1
}
wait_ui 'marker=preserved-fixture'
wait_ui 'permission=false'
tap_text 'PREPARE UPDATE'
wait_ui 'error=Autorize a instalação de apps desta fonte.'
wait_ui 'code=1 marker=preserved-fixture state=idle'
tap_text 'AUTHORIZE SOURCE'
tap_text 'Allow from this source'
adb shell input keyevent 4
wait_ui 'permission=true'
tap_text 'PREPARE UPDATE'
wait_ui 'state=awaiting_confirmation'
tap_text 'CANCEL UPDATE'
wait_ui 'state=idle'
# A cancelled install must leave the installed version and app data intact.
wait_ui 'code=1 marker=preserved-fixture state=idle'
tap_text 'PREPARE UPDATE'
wait_ui 'state=awaiting_confirmation'
# Simulate unexpected process death before system consent; a new Activity cannot revive the old Intent.
adb shell am force-stop com.bevans.app
adb shell am start -n com.bevans.app/expo.modules.bevansupdates.FixtureActivity
wait_ui 'canConfirm=false'
tap_text 'CANCEL UPDATE'
wait_ui 'code=1 marker=preserved-fixture state=idle'
tap_text 'PREPARE UPDATE'
wait_ui 'state=awaiting_confirmation'
tap_text 'CONFIRM UPDATE'
tap_text 'Cancel'
adb shell am start -n com.bevans.app/expo.modules.bevansupdates.FixtureActivity
wait_ui 'code=1 marker=preserved-fixture state=idle'
tap_text 'PREPARE UPDATE'
wait_ui 'state=awaiting_confirmation'
tap_text 'CONFIRM UPDATE'
# No appops, silent replacement, uninstall or adb install -r: confirm via system UI.
tap_text 'Update' 'Install'
for i in $(seq 1 60); do
  if adb shell dumpsys package com.bevans.app | grep -q 'versionCode=2 '; then break; fi
  sleep 1
done
adb shell dumpsys package com.bevans.app | grep 'versionCode=2 '
adb shell am start -n com.bevans.app/expo.modules.bevansupdates.FixtureActivity
wait_ui 'code=2 marker=preserved-fixture state=idle'
adb shell run-as com.bevans.app cat shared_prefs/fixture-data.xml | grep 'preserved-fixture'
adb shell run-as com.bevans.app cat shared_prefs/bevans-updates-v2.xml | grep -q installed
echo 'Fixture: actual PackageInstaller update 1 -> 2, explicit system consent and private marker retained.'
