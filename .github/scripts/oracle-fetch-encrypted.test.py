import importlib.util
from io import BytesIO
from pathlib import Path
import tempfile
import unittest
from zipfile import ZipFile
from urllib.request import Request

MODULE = Path(__file__).with_name('oracle-fetch-encrypted.py')
spec = importlib.util.spec_from_file_location('oracle_fetch', MODULE)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class FetchEncryptedTests(unittest.TestCase):
    def test_redirect_never_forwards_authorization(self):
        source = Request(mod.API + '/repos/' + mod.REPO + '/actions/artifacts/123/zip',
                         headers={'Authorization': 'Bearer fixture'})
        handler = mod.ArtifactRedirect()
        safe = handler.redirect_request(source, None, 302, 'Found', {},
                                        'https://example.blob.core.windows.net/fixture')
        self.assertIsNone(safe.get_header('Authorization'))
        for url in ('http://example.blob.core.windows.net/fixture',
                    'https://example.invalid/fixture',
                    'https://name@example.blob.core.windows.net/fixture'):
            with self.assertRaises(ValueError):
                handler.redirect_request(source, None, 302, 'Found', {}, url)

    def test_selects_only_exact_run_and_unexpired_artifact(self):
        item = {'name': 'bevans-release-prepared', 'expired': False,
                'workflow_run': {'id': 42}}
        self.assertIs(mod.select_artifact([item], 42), item)
        for bad in ({**item, 'expired': True},
                    {**item, 'workflow_run': {'id': 43}},
                    {**item, 'name': 'other'}):
            with self.assertRaises(ValueError):
                mod.select_artifact([bad], 42)
        with self.assertRaises(ValueError):
            mod.select_artifact([item, item], 42)

    def make_zip(self, names):
        content = BytesIO()
        with ZipFile(content, 'w') as z:
            for name in names:
                z.writestr(name, b'BEVANS02encrypted')
        return content.getvalue()

    def test_accepts_only_complete_encrypted_bundle(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / 'good.zip').write_bytes(self.make_zip(mod.ALLOWED))
            (root / 'out').mkdir()
            mod.extract_encrypted(root / 'good.zip', root / 'out')
            self.assertEqual({x.name for x in (root / 'out').iterdir()}, mod.ALLOWED)
            self.assertTrue(all(x.read_bytes() == b'BEVANS02encrypted' for x in (root / 'out').iterdir()))

    def test_rejects_missing_extra_and_traversal_entries(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            for i, names in enumerate((mod.ALLOWED - {'checksums.sha256.enc'},
                                       mod.ALLOWED | {'extra.enc'},
                                       mod.ALLOWED | {'../escape.enc'})):
                path = root / f'{i}.zip'
                path.write_bytes(self.make_zip(names))
                with self.assertRaises(ValueError):
                    mod.extract_encrypted(path, root)


if __name__ == '__main__':
    unittest.main()
