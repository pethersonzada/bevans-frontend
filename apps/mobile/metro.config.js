const path = require('node:path');
const {getDefaultConfig}=require('expo/metro-config');
const config=getDefaultConfig(__dirname);
// Dependências continuam independentes; apenas os módulos TS puros são externos.
config.watchFolders=[...new Set([...(config.watchFolders||[]),path.resolve(__dirname,'../../packages')])];
module.exports=config;
