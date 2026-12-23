"""Read-only evidence for BeVans Android homologation. Run from repository checkout."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

PACKAGE = "com.bevans.app"
LIMIT = 2_147_483_647


def run(*args):
    return subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          text=True, timeout=120, check=True, env={**os.environ, "LC_ALL": "C"}).stdout


def inspect_device(remote, distributed, highwater, expected, command=run):
    def base():
        paths = command("adb", "shell", "pm", "path", PACKAGE).splitlines()
        matches = [line[8:] for line in paths if re.fullmatch(r"package:/data/app/[a-zA-Z0-9./_+=~-]+/base\.apk", line)]
        if len(matches) != 1 or ".." in matches[0].split("/"):
            raise ValueError("APK base ausente ou ambíguo")
        return matches[0]

    source = base()
    with tempfile.TemporaryDirectory() as temp:
        target = str(Path(temp) / "installed.apk")
        command("adb", "pull", source, target)
        pulled = Path(target)
        if not pulled.is_file() or pulled.is_symlink() or pulled.stat().st_size == 0:
            raise ValueError("APK instalado não foi copiado integralmente")
        if base() != source:
            raise ValueError("Instalação mudou durante leitura")
        before = pulled.stat()
        verify = command("apksigner", "verify", "--print-certs", target)
        signers = re.findall(r"^Signer #\d+ certificate SHA-256 digest: ([0-9a-fA-F]{64})$", verify, re.M)
        if [s.lower() for s in signers] != [expected.lower()]:
            raise ValueError("Assinatura instalada incompatível")
        package = command("aapt", "dump", "badging", target)
        match = re.match(r"package: name='com\.bevans\.app' versionCode='([1-9][0-9]*)'", package)
        if not match:
            raise ValueError("Identidade Android inválida")
        installed = int(match[1])
        after = pulled.stat()
        if (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns) != (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns):
            raise ValueError("APK instalado alterado durante validação")
    if remote is None and distributed is None and highwater is None:
        return dict(installed=installed, certificateSha256=expected)
    if any(type(v) is not int for v in (remote, distributed, highwater)) or min(remote, distributed, installed) < 1 or highwater < 0:
        raise ValueError("Versionamento inválido")
    baseline = max(installed, remote, distributed, highwater)
    if baseline + 2 > LIMIT:
        raise ValueError("Sem espaço para duas versões")
    return dict(installed=installed, certificateSha256=expected, baseline=baseline,
                bootstrapMinimum=baseline + 1, secondMinimum=baseline + 2)


def inspect_candidate(candidate, evidence, expected, command=run):
    """Fail closed on unsigned, mismatched, or non-upgrade candidate APKs."""
    path = Path(candidate)
    if not path.is_file() or path.is_symlink() or not 0 < path.stat().st_size < 2**31:
        raise ValueError("APK candidato ausente ou inválido")
    before = path.stat()
    verification = command("apksigner", "verify", "--print-certs", str(path))
    signers = re.findall(r"^Signer #\d+ certificate SHA-256 digest: ([0-9a-fA-F]{64})$",
                         verification, re.M)
    if [s.lower() for s in signers] != [expected.lower()]:
        raise ValueError("Certificado candidato incompatível")
    badging = command("aapt", "dump", "badging", str(path))
    match = re.match(r"package: name='com\.bevans\.app' versionCode='([1-9][0-9]*)'", badging)
    if not match:
        raise ValueError("Pacote candidato inválido")
    code = int(match[1])
    if not evidence["bootstrapMinimum"] <= code <= LIMIT:
        raise ValueError("versionCode candidato não supera o piso")
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
    after = path.stat()
    if (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns) != (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns):
        raise ValueError("APK candidato alterado durante validação")
    return {"candidateVersionCode": code, "candidateSha256": h.hexdigest(),
            "certificateSha256": expected, "candidateBytes": path.stat().st_size}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("remote", "distributed", "highwater"):
        parser.add_argument("--" + field, type=int)
    parser.add_argument("--candidate-apk", help="APK de homologação local, sem instalar")
    args = parser.parse_args()
    supplied = [getattr(args, key) is not None for key in ("remote", "distributed", "highwater")]
    if any(supplied) and not all(supplied):
        parser.error("--remote, --distributed e --highwater devem ser fornecidos juntos")
    if args.candidate_apk and not all(supplied):
        parser.error("--candidate-apk exige --remote, --distributed e --highwater")
    contract = Path(__file__).resolve().parents[2] / "packages/updates/index.ts"
    cert, = re.findall(r"export const CERT\s*=\s*['\"]([a-f0-9]{64})['\"]", contract.read_text())
    try:
        evidence = inspect_device(args.remote, args.distributed, args.highwater, cert)
        if args.candidate_apk:
            evidence["candidate"] = inspect_candidate(args.candidate_apk, evidence, cert)
        print(json.dumps(evidence))
    except ValueError as error:
        raise SystemExit(f"Homologação bloqueada: {error}") from None
    except (OSError, subprocess.SubprocessError):
        raise SystemExit("Confira adb, aparelho autorizado e Build Tools. Evidência indisponível.") from None
