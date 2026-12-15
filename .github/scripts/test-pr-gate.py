import unittest
from pathlib import Path
import re
from pr_gate import EXPECTED, verify


class GateTest(unittest.TestCase):
    def setUp(self):
        self.results = {name: {"result": "success"} for name in EXPECTED}

    def test_all_success(self):
        verify(self.results)

    def test_every_non_success_rejected(self):
        for name in EXPECTED:
            for result in ("failure", "cancelled", "skipped", "neutral", "", None):
                with self.subTest(name=name, result=result):
                    with self.assertRaises(ValueError):
                        verify({**self.results, name: {"result": result}})

    def test_missing_validation(self):
        for name in EXPECTED:
            with self.assertRaises(ValueError):
                verify({k: v for k, v in self.results.items() if k != name})

    def test_extra_or_malformed_validation(self):
        for payload in ({**self.results, "extra": {"result": "success"}},
                        {**self.results, next(iter(EXPECTED)): None}, {}, [], None):
            with self.assertRaises(ValueError):
                verify(payload)

    def test_workflow_needs_match_policy(self):
        path = Path(__file__).resolve().parents[1] / "workflows" / "frontend-pr-gate.yml"
        content = path.read_text()
        gate = content.split("\\n  gate:", 1)[1] if "\\n  gate:" in content else content.split("\n  gate:", 1)[1]
        actual = set(re.search(r"needs: \[([^\]]+)\]", gate).group(1).split(", "))
        self.assertEqual(actual, EXPECTED)
        self.assertIn("if: ${{ always() }}", gate)
        self.assertNotIn("paths:", content.split("permissions:", 1)[0])
        self.assertNotIn("secrets:", content)
        self.assertNotIn("continue-on-error:", content)
        self.assertNotIn("pull_request_target:", content)
        self.assertIn("branches: [main]", content)
        self.assertIn("name: BeVans frontend - gate obrigatorio", gate)


if __name__ == "__main__":
    unittest.main()
