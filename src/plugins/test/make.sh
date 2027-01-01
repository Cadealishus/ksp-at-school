#!/bin/sh
# make.sh <folder> : compiles the test plugins (needs Mono's "mcs")
set -e; here=$(dirname "$0"); out=$1; mkdir -p "$out"
q() { mcs -nologo -optimize+ -nowarn:0169,0649,0067,0414,0108,0660,0661 "$@"; }
q -target:library -out:"$out/UnityEngine.dll" "$here/stubs/UnityEngine.cs"
q -target:library -r:"$out/UnityEngine.dll" -out:"$out/Assembly-CSharp.dll" "$here/stubs/Assembly-CSharp.cs"
q -target:library -r:"$out/UnityEngine.dll" -r:"$out/Assembly-CSharp.dll" -out:"$out/HelloKerbals.dll" "$here/HelloKerbals.cs"
q -target:library -r:"$out/UnityEngine.dll" -r:"$out/Assembly-CSharp.dll" -out:"$out/Pilot.dll" "$here/Pilot.cs"
q -out:"$out/Language.exe" "$here/Language.cs"
