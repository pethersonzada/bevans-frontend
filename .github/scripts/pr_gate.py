"""Gate de PR: falha fechada, sem consultar runs de outros SHAs."""
import json
import os
import sys

EXPECTED = frozenset(["android","web","browser","shared","navigation","excursion","native","release_dry_run","reservation","assistant","eas_context","policy"])


def verify(needs):
    if not isinstance(needs, dict) or set(needs) != EXPECTED:
        raise ValueError("Conjunto de validações ausente ou inesperado")
    failed = sorted(name for name, value in needs.items()
                    if not isinstance(value, dict) or value.get("result") != "success")
    if failed:
        raise ValueError("Validações sem sucesso: " + ", ".join(failed))


def main():
    try:
        verify(json.loads(os.environ["NEEDS_JSON"]))
    except (ValueError, KeyError, TypeError) as exc:
        print(f"Gate reprovado: {exc}", file=sys.stderr)
        return 1
    print("Gate aprovado: todas as validações obrigatórias concluídas com sucesso.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
