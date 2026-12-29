#!/usr/bin/env python3
"""Baixa somente artefatos .enc do Actions para staging privado na Oracle.

Não descriptografa, não assina e não altera o canal publicado.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import tempfile
from urllib.parse import urlsplit
from urllib.request import Request, HTTPRedirectHandler, build_opener
from zipfile import ZipFile

API = 'https://api.github.com'
REPO = 'pethersonzada/bevans-frontend'
ALLOWED = {'bevans-arm64.apk.enc', 'bevans-universal.apk.enc',
           'update-manifest.json.enc', 'update-manifest.json.sig.enc',
           'checksums.sha256.enc', 'release-notes.md.enc'}
MAX_ZIP = 500 * 1024 * 1024


class ArtifactRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urlsplit(newurl)
        if (not re.fullmatch(re.escape(API) + r'/repos/' + re.escape(REPO) + r'/actions/artifacts/[1-9][0-9]*/zip', req.full_url)
                or target.scheme != 'https' or target.username or target.password
                or not target.hostname or target.port not in (None, 443)
                or not target.hostname.endswith(('.blob.core.windows.net', '.actions.githubusercontent.com', '.githubusercontent.com'))):
            raise ValueError('Redirecionamento de artifact não permitido')
        # Never forward the GitHub bearer token to the download host.
        return Request(newurl, headers={'User-Agent': 'BeVans-Oracle'})

def request(url, token):
    if not url.startswith(API + '/repos/' + REPO + '/'):
        raise ValueError('URL inválida')
    req = Request(url, headers={'Authorization': 'Bearer ' + token,
                                'Accept': 'application/vnd.github+json',
                                'X-GitHub-Api-Version': '2022-11-28'})
    return build_opener(ArtifactRedirect()).open(req, timeout=45)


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
    parser.add_argument('--attempt', type=int, required=True)
    parser.add_argument('--destination', type=Path, required=True)
    args = parser.parse_args()
    if args.run_id <= 0 or args.attempt <= 0 or not re.fullmatch('[a-f0-9]{40}', args.sha):
        parser.error('run-id ou SHA inválido')
    token = os.environ.get('GH_TOKEN', '')
    if not token:
        parser.error('GH_TOKEN obrigatório; nunca inserir no comando')
    if args.destination.exists():
        parser.error('Destino já existe; não sobrescrever')
    base = f'{API}/repos/{REPO}/actions/runs/{args.run_id}'
    with request(base, token) as response:
        run = json.load(response)
    if (run.get('id') != args.run_id or run.get('run_attempt') != args.attempt
            or run.get('head_sha') != args.sha or run.get('conclusion') != 'success'
            or run.get('status') != 'completed' or run.get('event') != 'workflow_dispatch'
            or run.get('head_branch') != 'main' or run.get('head_repository', {}).get('full_name') != REPO
            or run.get('path', '').split('@')[0] != '.github/workflows/bevans-update-release.yml'):

        raise ValueError('Run não aprovado, incompleto ou SHA divergente')
    with request(base + '/artifacts?per_page=100', token) as response:
        listing = json.load(response)
    artifact = select_artifact(listing.get('artifacts', []), args.run_id)
    digest = artifact.get('digest', '')
    if (not re.fullmatch(r'sha256:[a-f0-9]{64}', digest)
            or not isinstance(artifact.get('id'), int) or artifact['id'] <= 0
            or not isinstance(artifact.get('size_in_bytes'), int)
            or not 0 < artifact['size_in_bytes'] <= MAX_ZIP
            or not run.get('run_started_at') or not artifact.get('created_at')
            or artifact['created_at'] < run['run_started_at']):
        raise ValueError('Digest, tamanho ou tentativa do artifact não confirmados')
    args.destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if args.destination.parent.is_symlink() or args.destination.parent.stat().st_mode & 0o077:
        raise ValueError('Staging deve ser diretório privado, sem symlink')
    with tempfile.TemporaryDirectory(prefix='.bevans-encrypted-', dir=args.destination.parent) as tmp:
        tmp = Path(tmp)
        with request(f"{API}/repos/{REPO}/actions/artifacts/{artifact['id']}/zip", token) as response, open(tmp / 'artifact.zip', 'wb') as dest:
            copy_bounded(response, dest, MAX_ZIP)
        if (tmp / 'artifact.zip').stat().st_size > MAX_ZIP:
            raise ValueError('ZIP acima do limite')
        with open(tmp / 'artifact.zip', 'rb') as archive:
            sha = hashlib.sha256()
            for chunk in iter(lambda: archive.read(1024 * 1024), b''):
                sha.update(chunk)
            if 'sha256:' + sha.hexdigest() != digest:
                raise ValueError('Digest do artifact divergente')
        stage = tmp / 'encrypted'
        stage.mkdir(mode=0o700)
        extract_encrypted(tmp / 'artifact.zip', stage)
        stage.rename(args.destination)
    print('Artefatos criptografados recebidos em staging. Nenhuma publicação realizada.')


if __name__ == '__main__':
    main()
