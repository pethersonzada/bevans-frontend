import runpy,unittest
check=runpy.run_path(__import__('pathlib').Path(__file__).with_name('bootstrap-device.py'))['inspect_device']
class Test(unittest.TestCase):
 def setUp(self):
  self.reply={'adb':'package:/data/app/~~foo/com.bevans.app-123=/base.apk','aapt':"package: name='com.bevans.app' versionCode='32'",'apksigner':'Signer #1 certificate SHA-256 digest: '+'a'*64}
 def probe(self,x=36):
  return check(33,31,x,'a'*64,lambda tool,*args:self.reply[tool])
 def test_floor(self):
  self.assertEqual(self.probe()['bootstrapMinimum'],37)
  self.assertEqual(self.probe(0)['secondMinimum'],35)
 def test_wrong_cert(self):
  self.reply['apksigner']+='b'
  self.assertRaises(ValueError,self.probe)
 def test_multi(self):
  self.reply['apksigner']+='\n'+self.reply['apksigner']
  self.assertRaises(ValueError,self.probe)
 def test_package(self):
  self.reply['aapt']=self.reply['aapt'].replace('app','app2')
  self.assertRaises(ValueError,self.probe)
 def test_overflow(self):
  self.assertRaises(ValueError,self.probe,2147483646)
 def test_missing(self):
  self.reply['adb']=''
  self.assertRaises(ValueError,self.probe)
