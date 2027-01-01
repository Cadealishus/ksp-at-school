#!/bin/sh
# Compiles Extras.cs (needs Mono's "mcs") and writes extras.b64, which make.js puts into the script.
set -e; cd "$(dirname "$0")"; tmp=$(mktemp -d)
mcs -nologo -optimize+ -nowarn:0108,0169,0649,0660,0661 -target:library -out:"$tmp/UnityEngine.dll" UnityNames.cs UnityNames2.cs
mcs -nologo -optimize+ -nowarn:0169,0649 -unsafe -target:library -r:System.Core -r:"$tmp/UnityEngine.dll" -out:"$tmp/ModuleManager.dll" Extras.cs More.cs Helpers.cs
base64 -w 0 "$tmp/ModuleManager.dll" > extras.b64; cp "$tmp/ModuleManager.dll" "${1:-$tmp}/"; rm -r "$tmp"; wc -c extras.b64
