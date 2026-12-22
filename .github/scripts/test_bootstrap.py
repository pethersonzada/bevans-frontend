"""Regressões locais para a inspeção read-only do APK Android instalado."""
import runpy
import unittest
from pathlib import Path

check = runpy.run_path(Path(__file__).with_name("bootstrap-device.py"))["inspect_device"]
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

    def test_no_install_or_device_mutation(self):
        self.probe()
        self.assertEqual([name for name, _ in self.calls],
                         ["adb", "adb", "adb", "apksigner", "aapt"])
        self.assertEqual(self.calls[1][1][0], "pull")
        self.assertTrue(all(args[0] in ("shell", "pull") for name, args in self.calls if name == "adb"))

if __name__ == "__main__":
    unittest.main()
