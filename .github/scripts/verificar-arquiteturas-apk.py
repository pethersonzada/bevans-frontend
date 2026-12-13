"""Confere as ABIs efetivamente empacotadas; não confia apenas no parâmetro Gradle."""
import argparse
import zipfile

ESPERADAS = {
    "universal": {"armeabi-v7a", "arm64-v8a", "x86", "x86_64"},
    "arm64": {"arm64-v8a"},
}


def verificar(apk, variante):
    with zipfile.ZipFile(apk) as arquivo:
        bibliotecas = [
            nome.split("/")
            for nome in arquivo.namelist()
            if nome.startswith("lib/") and nome.endswith(".so")
        ]
    abis = {partes[1] for partes in bibliotecas if len(partes) == 3}
    if abis != ESPERADAS[variante]:
        raise ValueError(f"ABIs incompatíveis: esperadas {sorted(ESPERADAS[variante])}, encontradas {sorted(abis)}")
    return abis


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk")
    parser.add_argument("variante", choices=ESPERADAS)
    args = parser.parse_args()
    print("ABIs verificadas:", ", ".join(sorted(verificar(args.apk, args.variante))))
