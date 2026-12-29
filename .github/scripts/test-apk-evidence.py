import contextlib
import importlib.util
import io
import json
import os
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch
spec=importlib.util.spec_from_file_location("evidence",Path(__file__).with_name("apk-evidence.py"))
e=importlib.util.module_from_spec(spec)
spec.loader.exec_module(e)
SHA="a"*40
class Evidence(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
        self.apk=self.root/"fixture.apk"
        self.remote=self.root/"remote.json"
        self.out=self.root/"meta.json"
        self.remote.write_text('{"versionCode":1}')
        self.make_zip(["arm64-v8a"])
        self.sig="Signer #1 certificate SHA-256 digest: "+e.CERT
        self.badging="package: name='com.bevans.app' versionCode='1' versionName='1.0.0'"
    def make_zip(self,abis,mapbox=True):
        with zipfile.ZipFile(self.apk,"w") as z:
            for abi in abis:
                z.writestr("lib/"+abi+"/"+("libmapbox.so" if mapbox else "libother.so"),b"synthetic")
    def verify(self,sha=SHA,variant="arm64"):
        with patch.object(e,"tool",side_effect=lambda n:n), patch.object(e.subprocess,"check_output",side_effect=[self.sig,self.badging]), patch.dict(os.environ,{"GITHUB_RUN_ID":"123","GITHUB_RUN_ATTEMPT":"1"}), contextlib.redirect_stdout(io.StringIO()):
            e.verify(str(self.apk),variant,sha,str(self.remote),str(self.out))
        return json.loads(self.out.read_text())
    def test_valid(self):
        self.assertEqual(self.verify()["abis"],["arm64-v8a"])
    def test_wrong_cert(self):
        self.sig="Signer #1 certificate SHA-256 digest: "+"0"*64
        with self.assertRaises(ValueError):self.verify()
    def test_wrong_package(self):
        self.badging=self.badging.replace("com.bevans.app","com.example.invalid")
        with self.assertRaises(ValueError):self.verify()
    def test_version_below(self):
        self.badging=self.badging.replace("versionCode='1'","versionCode='0'")
        self.remote.write_text('{"versionCode":0}')
        with self.assertRaises(ValueError):self.verify()
    def test_remote_mismatch(self):
        self.remote.write_text('{"versionCode":2}')
        with self.assertRaises(ValueError):self.verify()
    def test_bad_remote(self):
        for value in ['{}','null','{"versionCode":true}','{"versionCode":1.2}','{']:
            with self.subTest(value=value):
                self.remote.write_text(value)
                with self.assertRaises(ValueError):self.verify()
    def test_bad_sha(self):
        with self.assertRaises(ValueError):self.verify("main")
    def test_bad_variant(self):
        with self.assertRaises(ValueError):self.verify(variant="x86")
    def test_unexpected_abis(self):
        self.make_zip(["arm64-v8a","x86"])
        with self.assertRaises(ValueError):self.verify()
    def test_missing_mapbox(self):
        self.make_zip(["arm64-v8a"],False)
        with self.assertRaises(ValueError):self.verify()
    def test_missing_badging(self):
        self.badging=""
        with self.assertRaises(ValueError):self.verify()
    def pair(self):
        self.make_zip(['arm64-v8a'])
        b=self.verify()
        self.make_zip(e.ABIS["universal"])
        a=self.verify(variant="universal")
        return a,b
    def compare(self,a,b):
        p,q=self.root/"a.json",self.root/"b.json"
        p.write_text(json.dumps(a));q.write_text(json.dumps(b))
        with contextlib.redirect_stdout(io.StringIO()):e.compare(p,q)
    def test_valid_pair(self):
        self.compare(*self.pair())
    def test_native_mismatch(self):
        a,b=self.pair();b["libraries"]["arm64-v8a"].append("libextra.so")
        with self.assertRaises(ValueError):self.compare(a,b)
    def test_revision_mismatch(self):
        a,b=self.pair();b["revision"]="b"*40
        with self.assertRaises(ValueError):self.compare(a,b)
    def test_wrong_variant_pair(self):
        a,b=self.pair()
        with self.assertRaises(ValueError):self.compare(b,a)
    def test_invalid_metadata(self):
        for key,value in [("revision","bad"),("sha256",None),("bytes",0),("versionCode",True),("package","wrong"),("abis",[]),("libraries",{}),("run_id",None),("artifact","wrong"),("installation_tested",True),("versionName","")]:
            with self.subTest(key=key):
                a,b=self.pair();b[key]=value
                with self.assertRaises(ValueError):self.compare(a,b)
    def test_missing_metadata(self):
        a,b=self.pair();del b["sha256"]
        with self.assertRaises(ValueError):self.compare(a,b)
if __name__=="__main__":unittest.main()
