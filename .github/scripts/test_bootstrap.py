"""Regressões locais para a inspeção read-only do APK Android instalado."""
import runpy
import tempfile
import hashlib
import unittest
from unittest.mock import patch
from pathlib import Path

module = runpy.run_path(Path(__file__).with_name("bootstrap-device.py"))
check = module["inspect_device"]
inspect_candidate = module["inspect_candidate"]
CERT = "a" * 64

class BootstrapEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.responses = {
            "adb": "package:/data/app/~~foo/com.bevans.app-123=/base.apk",
            "aapt": "package: name='com.bevans.app' versionCode='32' versionName='1.0.0'",
            "apksigner": "Signer #1 certificate SHA-256 digest: " + CERT,
        }
        self.calls = []

    def command(self, tool, *args):
        self.calls.append((tool, args))
        if tool == "adb" and args[0] == "pull":
            Path(args[2]).write_bytes(b"synthetic apk for mocked tools")
            return "1 file pulled"
        return self.responses[tool]

    def probe(self, highwater=36, expected=CERT):
        return check(33, 31, highwater, expected, self.command)

    def test_device_only_without_remote_baselines(self):
        evidence = check(None, None, None, CERT, self.command)
        self.assertEqual(evidence, {"installed": 32, "certificateSha256": CERT})
        self.assertNotIn("bootstrapMinimum", evidence)

    def test_partial_remote_baselines_rejected(self):
        with self.assertRaisesRegex(ValueError, "Versionamento inválido"):
            check(33, None, 36, CERT, self.command)

    def test_version_floor(self):
        self.assertEqual(self.probe()["bootstrapMinimum"], 37)
        self.assertEqual(self.probe(0)["secondMinimum"], 35)

    def test_installed_certificate_mismatch(self):
        with self.assertRaises(ValueError):
            self.probe(expected="b" * 64)

    def test_multiple_signers_rejected(self):
        self.responses["apksigner"] += "\n" + self.responses["apksigner"]
        with self.assertRaises(ValueError):
            self.probe()

    def test_wrong_package_rejected(self):
        self.responses["aapt"] = self.responses["aapt"].replace("com.bevans.app", "com.other.app")
        with self.assertRaises(ValueError):
            self.probe()

    def test_version_overflow(self):
        with self.assertRaises(ValueError):
            self.probe(highwater=2147483646)

    def test_missing_base_apk(self):
        self.responses["adb"] = ""
        with self.assertRaises(ValueError):
            self.probe()

    def test_reject_untrusted_adb_path(self):
        self.responses["adb"] = "package:/sdcard/Download/base.apk"
        with self.assertRaises(ValueError):
            self.probe()
        self.assertEqual(len(self.calls), 1)

    def test_reject_ambiguous_adb_paths(self):
        self.responses["adb"] += "\n" + self.responses["adb"]
        with self.assertRaises(ValueError):
            self.probe()

    def test_reject_zero_version(self):
        self.responses["aapt"] = "package: name='com.bevans.app' versionCode='0'"
        with self.assertRaises(ValueError):
            self.probe()

    def test_missing_pulled_apk_rejected(self):
        def no_copy(tool, *args):
            if tool == "adb" and args[0] == "pull":
                return "1 file pulled"
            return self.responses[tool]
        with self.assertRaisesRegex(ValueError, "não foi copiado"):
            check(33, 31, 36, CERT, no_copy)

    def test_candidate_verifies_signature_hash_and_floor(self):
        with tempfile.TemporaryDirectory() as temp:
            candidate = Path(temp) / "bootstrap.apk"
            candidate.write_bytes(b"synthetic candidate")
            evidence = self.probe()
            self.responses["aapt"] = "package: name='com.bevans.app' versionCode='37'"
            result = inspect_candidate(candidate, evidence, CERT, self.command)
            self.assertEqual(result["candidateVersionCode"], 37)
            self.assertEqual(result["candidateSha256"], hashlib.sha256(candidate.read_bytes()).hexdigest())

    def test_candidate_downgrade_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            candidate = Path(temp) / "bootstrap.apk"
            candidate.write_bytes(b"synthetic candidate")
            with self.assertRaisesRegex(ValueError, "não supera"):
                inspect_candidate(candidate, self.probe(), CERT, self.command)

    def test_candidate_wrong_signer_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            candidate = Path(temp) / "bootstrap.apk"
            candidate.write_bytes(b"synthetic candidate")
            self.responses["apksigner"] = "Signer #1 certificate SHA-256 digest: " + "b" * 64
            with self.assertRaisesRegex(ValueError, "Certificado"):
                inspect_candidate(candidate, {"bootstrapMinimum": 37}, CERT, self.command)

    def test_candidate_wrong_package_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            candidate = Path(temp) / "bootstrap.apk"
            candidate.write_bytes(b"synthetic candidate")
            self.responses["aapt"] = "package: name='com.other.app' versionCode='37'"
            with self.assertRaisesRegex(ValueError, "Pacote candidato inválido"):
                inspect_candidate(candidate, {"bootstrapMinimum": 37}, CERT, self.command)

    def test_candidate_multiple_signers_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            candidate = Path(temp) / "bootstrap.apk"
            candidate.write_bytes(b"synthetic candidate")
            self.responses["apksigner"] += "\\nSigner #2 certificate SHA-256 digest: " + CERT
            with self.assertRaisesRegex(ValueError, "Certificado candidato incompatível"):
                inspect_candidate(candidate, {"bootstrapMinimum": 37}, CERT, self.command)

    def test_installed_apk_mutation_during_verification_rejected(self):
        def mutating_command(tool, *args):
            if tool == "adb" and args[0] == "pull":
                Path(args[2]).write_bytes(b"synthetic apk")
                return "1 file pulled"
            if tool == "aapt":
                Path(args[-1]).write_bytes(b"changed apk during validation")
            return self.responses[tool]
        with self.assertRaisesRegex(ValueError, "instalado alterado"):
            check(33, 31, 36, CERT, mutating_command)

    def test_candidate_mutation_during_verification_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            candidate = Path(temp) / "bootstrap.apk"
            candidate.write_bytes(b"synthetic candidate")
            self.responses["aapt"] = "package: name='com.bevans.app' versionCode='37'"
            def mutating_command(tool, *args):
                if tool == "aapt":
                    candidate.write_bytes(b"changed apk candidate")
                return self.responses[tool]
            with self.assertRaisesRegex(ValueError, "alterado"):
                inspect_candidate(candidate, {"bootstrapMinimum": 37}, CERT, mutating_command)

    def test_candidate_symlink_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            original = Path(temp) / "bootstrap.apk"
            original.write_bytes(b"synthetic candidate")
            link = Path(temp) / "link.apk"
            link.symlink_to(original)
            with self.assertRaisesRegex(ValueError, "ausente ou inválido"):
                inspect_candidate(link, {"bootstrapMinimum": 37}, CERT, self.command)

    def test_cli_reports_validation_failure_without_traceback(self):
        script = Path(__file__).with_name("bootstrap-device.py")
        with patch("sys.argv", [str(script)]):
            with patch("subprocess.run") as subprocess_run:
                subprocess_run.return_value.stdout = ""
                with self.assertRaisesRegex(SystemExit, "Homologação bloqueada: APK base ausente"):
                    runpy.run_path(script, run_name="__main__")

    def test_no_install_or_device_mutation(self):
        self.probe()
        self.assertEqual([name for name, _ in self.calls],
                         ["adb", "adb", "adb", "apksigner", "aapt"])
        self.assertEqual(self.calls[1][1][0], "pull")
        self.assertTrue(all(args[0] in ("shell", "pull") for name, args in self.calls if name == "adb"))

if __name__ == "__main__":
    unittest.main()
