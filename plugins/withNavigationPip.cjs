const { withAndroidManifest, withMainActivity } = require('expo/config-plugins');
function habilitarManifesto(manifest) {
  const apps=manifest.manifest.application || [];
  const activity=apps.flatMap(a=>a.activity||[]).find(a=>/(^|\.)MainActivity$/.test(a.$?.['android:name']||''));
  if(!activity)throw Error('MainActivity ausente; não é possível configurar PiP com segurança');
  activity.$['android:supportsPictureInPicture']='true';
  const changes=new Set((activity.$['android:configChanges']||'').split('|').filter(Boolean));
  for(const c of ['screenSize','smallestScreenSize','screenLayout','orientation'])changes.add(c);
  activity.$['android:configChanges']=[...changes].join('|');
  return manifest;
}
function integrarActivity(source) {
  if(source.includes('// BEVANS_PIP_LIFECYCLE'))return source;
  const pos=source.lastIndexOf('}');
  if(pos<0||!source.includes('class MainActivity')||/override fun (onUserLeaveHint|onPictureInPictureModeChanged|onDestroy)\(/.test(source))
    throw Error('MainActivity incompatível com integração PiP; revisar o template Expo');
  return source.slice(0,pos)+`
  // BEVANS_PIP_LIFECYCLE
  override fun onUserLeaveHint() {
    super.onUserLeaveHint()
    expo.modules.bevanspip.PipController.onLeave(this)
  }
  override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: android.content.res.Configuration) {
    super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
    expo.modules.bevanspip.PipController.onMode(this, isInPictureInPictureMode)
  }
  override fun onDestroy() {
    expo.modules.bevanspip.PipController.onDestroyed(this)
    super.onDestroy()
  }
`+source.slice(pos);
}
module.exports = config => {
  config=withAndroidManifest(config,c=>{c.modResults=habilitarManifesto(c.modResults);return c;});
  return withMainActivity(config,c=>{
    if(c.modResults.language!=='kt')throw Error('PiP exige template Kotlin do Expo');
    c.modResults.contents=integrarActivity(c.modResults.contents);return c;
  });
};
module.exports.habilitarManifesto=habilitarManifesto;
module.exports.integrarActivity=integrarActivity;
