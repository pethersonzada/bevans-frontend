import importlib.util
import tempfile
import unittest
import zipfile
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "verificador", Path(__file__).with_name("verificar-arquiteturas-apk.py"))
verificador = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verificador)


class ArquiteturasTest(unittest.TestCase):
    def _testar(self, abis, variante, valido):
        with tempfile.TemporaryDirectory() as pasta:
            apk = Path(pasta) / "teste.apk"
            with zipfile.ZipFile(apk, "w") as arquivo:
                for abi in abis:
                    arquivo.writestr(f"lib/{abi}/libteste.so", b"fixture")
            if valido:
                self.assertEqual(verificador.verificar(apk, variante), set(abis))
            else:
                with self.assertRaises(ValueError):
                    verificador.verificar(apk, variante)

    def test_arm64(self):
        self._testar(["arm64-v8a"], "arm64", True)

    def test_universal(self):
        self._testar(["arm64-v8a", "armeabi-v7a", "x86", "x86_64"], "universal", True)

    def test_rejeita_abi_extra_ou_ausente(self):
        self._testar(["arm64-v8a", "x86"], "arm64", False)
        self._testar(["arm64-v8a"], "universal", False)
        self._testar([], "arm64", False)


if __name__ == "__main__":
    unittest.main()
