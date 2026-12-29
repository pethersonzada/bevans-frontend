#!/usr/bin/env python3
"""Open and verify the private Actions bundle on Oracle. Never publishes."""
import argparse
import json
import os
from pathlib import Path
import re
import runpy
import shutil
import stat
import subprocess
import sys
import tempfile
import zipfile
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

NAMES = ('bevans-arm64.apk', 'bevans-universal.apk', 'update-manifest.json',
         'update-manifest.json.sig', 'checksums.sha256', 'release-notes.md')
PUBLISHER = Path('/usr/local/sbin/bevans-publish-update')
ROOT = Path('/var/lib/bevans/updates')
MAX_BYTES = 500 * 1024 * 1024

def require(ok, message):
    if not ok:
        raise ValueError(message)

def private(path, directory=False):
    info = path.lstat()
    require((stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode))
            and info.st_uid == os.geteuid() and not info.st_mode & 0o077
            and (directory or info.st_nlink == 1), 'Armazenamento privado inválido')
    return info

def decrypt_file(source, dest, name, key):
    size = private(source).st_size
    require(38 + 256 <= size <= MAX_BYTES, 'Envelope fora do limite')
    try:
        with source.open('rb') as f:
            first = f.read(10)
            require(len(first) == 10 and first[:8] == b'BEVANS02', 'Cabeçalho inválido')
            length = int.from_bytes(first[8:], 'big')
            require(256 <= length <= 1024 and size >= 10 + length + 12 + 16, 'Envelope truncado')
            wrapped, nonce = f.read(length), f.read(12)
            header = first + wrapped + nonce
            f.seek(-16, os.SEEK_END)
            tag = f.read(16)
            secret = key.decrypt(wrapped, padding.OAEP(mgf=padding.MGF1(hashes.SHA256()),
                                                       algorithm=hashes.SHA256(), label=None))
            require(len(secret) == 32, 'Chave AES inválida')
            dec = Cipher(algorithms.AES(secret), modes.GCM(nonce, tag)).decryptor()
            dec.authenticate_additional_data(header + name.encode())
            f.seek(len(header))
            remaining = size - len(header) - 16
            with dest.open('xb') as out:
                os.fchmod(out.fileno(), 0o600)
                while remaining:
                    block = f.read(min(1024 * 1024, remaining))
                    require(block, 'Envelope truncado')
                    remaining -= len(block)
                    out.write(dec.update(block))
                out.write(dec.finalize())
                out.flush()
                os.fsync(out.fileno())
    except BaseException:
        dest.unlink(missing_ok=True)
        raise

def verify_bundle(folder, approval):
    # Use the installed, root-owned verifier only, not its publish/main entrypoint.
    for path in (PUBLISHER, PUBLISHER.with_name('bevans_retention.py')):
        info = path.lstat()
        require(stat.S_ISREG(info.st_mode) and info.st_uid == 0 and not info.st_mode & 0o022,
                'Verificador Oracle inseguro')
    sys.path.insert(0, str(PUBLISHER.parent))
    try:
        verify = runpy.run_path(str(PUBLISHER), run_name='bevans_verify_only')['verify']
        channel, code = verify(folder, ROOT)
    finally:
        sys.path.pop(0)
    m = json.loads((folder / 'update-manifest.json').read_text())
    expected = {'sha':m['commitSha'], 'channel':channel, 'versionCode':code,
                'versionName':m['versionName'], 'runId':m['provenance']['runId'],
                'runAttempt':m['provenance']['runAttempt']}
    expected.update({a['variant'] + 'Sha256': a['sha256'] for a in m['artifacts']})
    require(approval == expected, 'Manifesto diverge da aprovação exata')
    libraries = {}
    for variant in ('arm64', 'universal'):
        apk = folder / ('bevans-' + variant + '.apk')
        out = subprocess.check_output(['/usr/bin/aapt', 'dump', 'badging', str(apk)],
                                      env={'PATH':'/usr/bin:/bin','LC_ALL':'C'}, timeout=90, text=True)
        require(re.search(r"^package: name='com\.bevans\.app' versionCode='" + str(code)
                          + r"' versionName='" + re.escape(m['versionName']) + r"'", out, re.M)
                and not re.search(r'^application-debuggable', out, re.M), 'Metadados APK divergentes')
        with zipfile.ZipFile(apk) as z:
            libs = {}
            for name in z.namelist():
                parts = name.split('/')
                if len(parts)==3 and parts[0]=='lib' and parts[2].endswith('.so'):
                    libs.setdefault(parts[1],set()).add(parts[2])
            expected_abis = {'arm64-v8a'} if variant=='arm64' else {'arm64-v8a','armeabi-v7a','x86','x86_64'}
            require(set(libs)==expected_abis and all(any('mapbox' in n.lower() for n in x) for x in libs.values()), 'ABI divergente')
            libraries[variant] = libs['arm64-v8a']
    require(libraries['arm64']==libraries['universal'], 'Bibliotecas ARM64 divergentes')

def open_bundle(source, dest, key, approval, verifier=verify_bundle):
    private(source, True)
    private(dest.parent, True)
    require(not dest.exists() and not dest.is_symlink(), 'Destino já existe')
    require({p.name for p in source.iterdir()}=={n+'.enc' for n in NAMES}, 'Bundle incompleto')
    sizes = [private(source/(name+'.enc')).st_size for name in NAMES]
    require(sum(sizes)<=MAX_BYTES and shutil.disk_usage(dest.parent).free>sum(sizes)+64*1024*1024, 'Espaço insuficiente')
    with tempfile.TemporaryDirectory(prefix='.bevans-verified-', dir=dest.parent) as work:
        work = Path(work)
        stage = work/'bundle'
        stage.mkdir(mode=0o700)
        for name in NAMES:
            decrypt_file(source/(name+'.enc'), stage/name, name, key)
        verifier(stage, approval)
        require(not dest.exists() and not dest.is_symlink(), 'Destino já existe')
        stage.rename(dest)

def main():
    p=argparse.ArgumentParser()
    p.add_argument('confirmation')
    p.add_argument('--source', type=Path, required=True)
    p.add_argument('--destination', type=Path, required=True)
    p.add_argument('--key-file', type=Path, required=True)
    p.add_argument('--approval-file', type=Path, required=True)
    args=p.parse_args()
    require(args.confirmation=='PUBLICAR', 'Confirmação inválida')
    private(args.key_file);private(args.approval_file)
    key=serialization.load_pem_private_key(args.key_file.read_bytes(), password=None)
    require(isinstance(key,rsa.RSAPrivateKey) and key.key_size>=2048, 'Chave de transporte inválida')
    approval=json.loads(args.approval_file.read_text())
    open_bundle(args.source.absolute(), args.destination.absolute(), key, approval)
    print('Bundle validado em staging privado, sem distribuição.')

if __name__=='__main__':
    main()
