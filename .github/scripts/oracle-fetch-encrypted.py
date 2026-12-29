#!/usr/bin/env python3
"""Baixa somente artefatos .enc do Actions para staging privado na Oracle.

Não descriptografa, não assina e não altera o canal publicado.
"""
import argparse
import json
import os
from pathlib import Path
import re
import stat
import tempfile
from urllib.request import Request, urlopen
from zipfile import ZipFile

API = 'https://api.github.com'
REPO = 'pethersonzada/bevans-frontend'
ALLOWED = {'bevans-arm64.apk.enc', 'bevans-universal.apk.enc',
           'update-manifest.json.enc', 'update-manifest.json.sig.enc',
           'checksums.sha256.enc', 'release-notes.md.enc'}
MAX_ZIP = 500 * 1024 * 1024


def request(url, token):
    if not url.startswith(API + '/') and not url.startswith('https://'):
        raise ValueError('URL inválida')
    req = Request(url, headers={'Authorization': 'Bearer ' + token,
                                'Accept': 'application/vnd.github+json',
                                'X-GitHub-Api-Version': '2022-11-28'})
    return urlopen(req, timeout=45)


def select_artifact(items, run_id):
    candidates = [a for a in items if a.get('name') == 'bevans-release-prepared'
                  and not a.get('expired') and a.get('workflow_run', {}).get('id') == run_id]
    if len(candidates) != 1:
        raise ValueError('Artefato de release ausente, expirado ou ambíguo')
    return candidates[0]


def copy_bounded(source, dest, limit):
    total = 0
    while True:
        chunk = source.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > limit:
            raise ValueError('Download ou entrada acima do limite')
        dest.write(chunk)


def extract_encrypted(zip_path, output):
    with ZipFile(zip_path) as archive:
        infos = archive.infolist()
        names = [i.filename for i in infos]
        if set(names) != ALLOWED or len(names) != len(ALLOWED):
            raise ValueError('Conteúdo do artifact divergente')
        if sum(i.file_size for i in infos) > MAX_ZIP:
            raise ValueError('Artifact acima do limite')
        for info in infos:
            if info.is_dir() or info.file_size <= 0 or stat.S_IFMT(info.external_attr >> 16) == stat.S_IFLNK:
                raise ValueError('Entrada inválida')
            with archive.open(info) as source, open(output / info.filename, 'xb') as dest:
                copy_bounded(source, dest, info.file_size)
            os.chmod(output / info.filename, 0o600)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--run-id', type=int, required=True)
    parser.add_argument('--sha', required=True)
    parser.add_argument('--destination', type=Path, required=True)
    args = parser.parse_args()
    if args.run_id <= 0 or not re.fullmatch('[a-f0-9]{40}', args.sha):
        parser.error('run-id ou SHA inválido')
    token = os.environ.get('GH_TOKEN', '')
    if not token:
        parser.error('GH_TOKEN obrigatório; nunca inserir no comando')
    if args.destination.exists():
        parser.error('Destino já existe; não sobrescrever')
    base = f'{API}/repos/{REPO}/actions/runs/{args.run_id}'
    with request(base, token) as response:
        run = json.load(response)
    if run.get('head_sha') != args.sha or run.get('conclusion') != 'success' or run.get('status') != 'completed':
        raise ValueError('Run não aprovado, incompleto ou SHA divergente')
    with request(base + '/artifacts?per_page=100', token) as response:
        listing = json.load(response)
    artifact = select_artifact(listing.get('artifacts', []), args.run_id)
    args.destination.parent.mkdir(parents=True, exist_ok=True)
    os.chmod(args.destination.parent, 0o700)
    with tempfile.TemporaryDirectory(prefix='.bevans-encrypted-', dir=args.destination.parent) as tmp:
        tmp = Path(tmp)
        with request(artifact['archive_download_url'], token) as response, open(tmp / 'artifact.zip', 'wb') as dest:
            copy_bounded(response, dest, MAX_ZIP)
        if (tmp / 'artifact.zip').stat().st_size > MAX_ZIP:
            raise ValueError('ZIP acima do limite')
        stage = tmp / 'encrypted'
        stage.mkdir(mode=0o700)
        extract_encrypted(tmp / 'artifact.zip', stage)
        stage.rename(args.destination)
    print('Artefatos criptografados recebidos em staging. Nenhuma publicação realizada.')


if __name__ == '__main__':
    main()
