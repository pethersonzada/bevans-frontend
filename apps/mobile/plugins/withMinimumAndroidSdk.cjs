const {withGradleProperties}=require('expo/config-plugins');
module.exports=config=>withGradleProperties(config,c=>{
 const props=c.modResults.filter(x=>x.type!=='property'||x.key!=='android.minSdkVersion');
 props.push({type:'property',key:'android.minSdkVersion',value:'28'});
 c.modResults=props;
 return c;
});
