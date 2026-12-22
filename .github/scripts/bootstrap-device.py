"""Read-only evidence for BeVans Android homologation. Run from repository checkout."""
import argparse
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
        verify = command("apksigner", "verify", "--print-certs", target)
        signers = re.findall(r"^Signer #\d+ certificate SHA-256 digest: ([0-9a-fA-F]{64})$", verify, re.M)
        if [s.lower() for s in signers] != [expected.lower()]:
            raise ValueError("Assinatura instalada incompatível")
        package = command("aapt", "dump", "badging", target)
        match = re.match(r"package: name='com\.bevans\.app' versionCode='([1-9][0-9]*)'", package)
        if not match:
            raise ValueError("Identidade Android inválida")
        installed = int(match[1])
    if any(type(v) is not int for v in (remote, distributed, highwater)) or min(remote, distributed, installed) < 1 or highwater < 0:
        raise ValueError("Versionamento inválido")
    baseline = max(installed, remote, distributed, highwater)
    if baseline + 2 > LIMIT:
        raise ValueError("Sem espaço para duas versões")
    return dict(installed=installed, certificateSha256=expected, baseline=baseline,
                bootstrapMinimum=baseline + 1, secondMinimum=baseline + 2)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("remote", "distributed", "highwater"):
        parser.add_argument("--" + field, type=int, required=True)
    contract = Path(__file__).resolve().parents[2] / "packages/updates/index.ts"
    cert, = re.findall(r"export const CERT\s*=\s*['\"]([a-f0-9]{64})['\"]", contract.read_text())
    try:
        print(json.dumps(inspect_device(**vars(parser.parse_args()), expected=cert)))
    except (OSError, subprocess.SubprocessError):
        raise SystemExit("Confira adb, aparelho autorizado e Build Tools. Evidência indisponível.") from None
