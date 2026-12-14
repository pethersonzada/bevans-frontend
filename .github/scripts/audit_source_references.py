#!/usr/bin/env python3
"""Inventário de referências; candidatos são revisados manualmente antes de remover."""
import hashlib
import json
import re
import subprocess
from pathlib import Path

def tracked(root):
    return subprocess.check_output(["git", "-C", str(root), "ls-files", "-z"]).decode().rstrip("\0").split("\0")

def audit(root):
    files = tracked(root)
    source = {}
    digests = {}
    for name in files:
        p = root / name
        if not p.is_file() or p.stat().st_size > 2 * 1024 * 1024:
            continue
        if p.suffix.lower() not in {".java", ".kt", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".xml", ".json", ".md", ".yml", ".yaml", ".properties", ".sql", ".sh", ".gradle", ".css"}:
            continue
        if p.name in {"package-lock.json", "yarn.lock"}:
            continue
        raw = p.read_bytes()
        try:
            value = raw.decode()
        except UnicodeError:
            continue
        source[name] = value
        if p.suffix in {".java", ".kt", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py"} and len(raw) > 128:
            digests.setdefault(hashlib.sha256(raw).hexdigest(), []).append(name)
    print(json.dumps({"repo": str(root), "tracked": len(files), "text_examined": len(source), "legacy_name_paths": [n for n,v in source.items() if "vanbora" in v.lower()], "exact_duplicate_source": [v for v in digests.values() if len(v)>1]}, ensure_ascii=False))
    for name,value in source.items():
        if not name.endswith(".java"):
            continue
        imports = list(re.finditer(r"(?m)^\s*import\s+(?:static\s+)?[\w.]+\.([\w]+)\s*;", value))
        body = re.sub(r"(?m)^\s*import\s+[^;]+;", "", value)
        body = re.sub(r'(?s)/\*.*?\*/|//[^\n]*|"(?:\\.|[^"\\])*"', "", body)
        unused = [m.group(1) for m in imports if not re.search(r"\b" + re.escape(m.group(1)) + r"\b", body)]
        if unused:
            print(json.dumps({"java_import_candidate": name, "names": unused}, ensure_ascii=False))
    for name,value in source.items():
        if name not in {"apps/mobile/package.json", "apps/web/package.json", "package.json"}:
            continue
        manifest = json.loads(value)
        parent = str(Path(name).parent)
        for dep in sorted(manifest.get("dependencies", {})):
            refs = [n for n,v in source.items() if n != name and (parent == "." or n.startswith(parent+"/") or n.startswith(".github/")) and dep in v]
            if not refs:
                print(json.dumps({"dependency_without_literal_reference": dep, "manifest": name}))
audit(Path("."))
audit(Path("backend-validation"))
