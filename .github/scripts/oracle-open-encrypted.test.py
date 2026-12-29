import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

spec=importlib.util.spec_from_file_location('open_encrypted',Path(__file__).with_name('oracle-open-encrypted.py'))
mod=importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
class EnvelopeTests(unittest.TestCase):
    def seal(self, name, key, data):
        secret,nonce=os.urandom(32),os.urandom(12)
        wrap=key.public_key().encrypt(secret,padding.OAEP(mgf=padding.MGF1(hashes.SHA256()),algorithm=hashes.SHA256(),label=None))
        header=b'BEVANS02'+len(wrap).to_bytes(2,'big')+wrap+nonce
        return header+AESGCM(secret).encrypt(nonce,data,header+name.encode())
    def test_bundle_round_trip_and_rejected_tampering(self):
        with tempfile.TemporaryDirectory() as root:
            root=Path(root);source=root/'enc';source.mkdir(mode=0o700);dest=root/'verified'
            key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
            for name in mod.NAMES:
                f=source/(name+'.enc');f.write_bytes(self.seal(name,key,name.encode()));f.chmod(0o600)
            def verifier(folder,approval):
                self.assertEqual(approval,{'fixture':True})
                self.assertEqual({p.name for p in folder.iterdir()},set(mod.NAMES))
                for name in mod.NAMES:self.assertEqual((folder/name).read_bytes(),name.encode())
            mod.open_bundle(source,dest,key,{'fixture':True},verifier)
            self.assertTrue(dest.is_dir())
            bad=source/'release-notes.md.enc';data=bytearray(bad.read_bytes());data[-1]^=1;bad.write_bytes(data)
            with self.assertRaises(Exception):mod.open_bundle(source,root/'rejected',key,{},verifier)
            self.assertFalse((root/'rejected').exists())
            self.assertFalse(any(p.name.startswith('.bevans-verified-') for p in root.iterdir()))
if __name__=='__main__':unittest.main()
