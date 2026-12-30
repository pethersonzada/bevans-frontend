"""Verify the signed APK, its upgrade metadata and native library coverage."""
import hashlib
import json
import os
import re
import subprocess
import sys
import zipfile
from pathlib import Path

CERT = "94acc46be73096c265c93ad15a1f3fafc673cfc3e8d7647ab7cd19f0a7abcaa8"
PACKAGE = "com.bevans.app"
ABIS = {"universal": {"armeabi-v7a", "arm64-v8a", "x86", "x86_64"}, "arm64": {"arm64-v8a"}}

def require(ok, message):
    if not ok:
        raise ValueError(message)

def tool(name):
    roots = Path(os.environ["ANDROID_HOME"]) / "build-tools"
    matches = [p for p in roots.glob("*/" + name) if p.is_file()]
    require(matches, name + " indisponível")
    return str(sorted(matches, key=lambda p: tuple(int(x) for x in re.findall(r"\d+",p.parent.name)))[-1])

def libraries(apk):
    with zipfile.ZipFile(apk) as z:
        result = {}
        for name in z.namelist():
            parts = name.split("/")
            if len(parts) == 3 and parts[0] == "lib" and parts[2].endswith(".so"):
                result.setdefault(parts[1], []).append(parts[2])
        return {abi: sorted(set(libs)) for abi, libs in sorted(result.items())}

def verify(apk, variant, revision, remote, output):
    require(variant in ABIS, "variante inválida")
    require(re.fullmatch(r"[0-9a-f]{40}", revision), "SHA inválido")
    signature = subprocess.check_output([tool("apksigner"), "verify", "--print-certs", apk], text=True)
    certs = re.findall(r"^(?:Signer #1|V[0-9.]+ Signer:) certificate SHA-256 digest:\s*([a-fA-F0-9]{64})$", signature, re.M)
    all_signers = re.findall(r"^(?:Signer #[0-9]+|V[0-9.]+ Signer:) certificate SHA-256 digest:\s*([a-fA-F0-9]{64})$", signature, re.M)
    require(len(all_signers) == 1 and len(certs) == 1 and certs[0].lower() == CERT, "certificado divergente")
    badging = subprocess.check_output([tool("aapt"), "dump", "badging", apk], text=True)
    match = re.search(r"^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'", badging, re.M)
    require(match is not None, "metadados do pacote ausentes")
    package, version, name = match.groups()
    version = int(version)
    raw = json.loads(Path(remote).read_text())
    require(isinstance(raw, dict), "metadados EAS inválidos")
    expected = raw.get("versionCode")
    require(type(expected) is int or (isinstance(expected, str) and re.fullmatch(r"[0-9]+", expected)), "versionCode remoto inválido")
    expected = int(expected)
    require(package == PACKAGE and version >= 1 and version == expected, "package/versionCode incompatível com baseline ou EAS remoto")
    libs = libraries(apk)
    require(set(libs) == ABIS[variant], "ABIs divergentes")
    require(all(any("mapbox" in n.lower() for n in names) for names in libs.values()), "biblioteca Mapbox ausente")
    with open(apk, "rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    metadata = dict(revision=revision, variant=variant, sha256=digest, certificate_sha256=CERT,
                    package=package, versionCode=version, versionName=name, remoteVersionCode=expected,
                    abis=sorted(libs), libraries=libs, bytes=Path(apk).stat().st_size,
                    run_id=os.environ.get("GITHUB_RUN_ID"), run_attempt=os.environ.get("GITHUB_RUN_ATTEMPT"),
                    artifact="bevans-preview-arm64" if variant=="arm64" else "bevans-preview",
                    retention_days=7, installation_tested=False)
    Path(output).write_text(json.dumps(metadata, indent=2)+"\n")
    print(json.dumps(metadata, indent=2))

def validate_metadata(m, variant):
    require(isinstance(m, dict), "metadados inválidos")
    require(m.get("variant") == variant, "variante incorreta")
    for key, length in (("revision",40),("sha256",64)):
        value = m.get(key)
        require(isinstance(value, str) and len(value)==length and re.fullmatch(r"[0-9a-f]+", value), "metadado inválido: "+key)
    require(m.get("certificate_sha256") == CERT and m.get("package") == PACKAGE, "identidade inválida")
    version = m.get("versionCode")
    require(type(version) is int and version >= 1 and type(m.get("remoteVersionCode")) is int and version == m.get("remoteVersionCode"), "versionCode inválido")
    require(isinstance(m.get("versionName"), str) and bool(m["versionName"].strip()), "versionName inválido")
    require(type(m.get("bytes")) is int and m["bytes"] > 0, "tamanho inválido")
    for key in ("run_id", "run_attempt"):
        require(isinstance(m.get(key), str) and re.fullmatch(r"[1-9][0-9]*", m[key]), "proveniência inválida: "+key)
    require(m.get("artifact") == ("bevans-preview-arm64" if variant=="arm64" else "bevans-preview"), "artefato inválido")
    require(m.get("installation_tested") is False, "instalação não comprovada")
    abis, libs = m.get("abis"), m.get("libraries")
    require(isinstance(abis, list) and all(isinstance(x,str) for x in abis) and len(abis)==len(set(abis)) and set(abis)==ABIS[variant], "ABIs incorretas")
    require(isinstance(libs,dict) and set(libs)==ABIS[variant], "bibliotecas ausentes")
    for names in libs.values():
        require(isinstance(names,list) and all(isinstance(n,str) and n.endswith(".so") for n in names) and len(names)==len(set(names)) and any("mapbox" in n.lower() for n in names), "bibliotecas inválidas")

def compare(universal, arm):
    a, b = (json.loads(Path(p).read_text()) for p in (universal, arm))
    validate_metadata(a, "universal")
    validate_metadata(b, "arm64")
    for key in ("revision", "certificate_sha256", "package", "versionCode", "versionName", "remoteVersionCode", "run_id", "run_attempt"):
        require(a[key] == b[key], "variantes divergem: " + key)
    require(a["variant"] == "universal" and b["variant"] == "arm64", "variantes incorretas")
    require(set(a["abis"]) == ABIS["universal"] and set(b["abis"]) == ABIS["arm64"], "ABIs incorretas")
    require(a["libraries"]["arm64-v8a"] == b["libraries"]["arm64-v8a"], "cobertura arm64 divergente")
    print(json.dumps({"revision":a["revision"], "versionCode":a["versionCode"], "versionName":a["versionName"], "universal_bytes":a["bytes"], "arm64_bytes":b["bytes"], "arm64_native_libraries":len(b["libraries"]["arm64-v8a"]), "installation_tested":False},indent=2))

if __name__ == "__main__":
    if sys.argv[1] == "compare":
        compare(*sys.argv[2:])
    else:
        verify(*sys.argv[1:])
