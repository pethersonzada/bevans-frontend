// Expo Router 57.0.32 imports the CommonJS namespace of query-string 7.
// query-string 9.5.1 fixes the vulnerable decoder, but exports its API as default.
// Remove this compatibility patch when upgrading to a Router with native support.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.dirname(require.resolve('expo-router/package.json'));
const pkg = require(path.join(root, 'package.json'));
assert.equal(pkg.version, '57.0.32', 'Reavaliar patch de query-string ao atualizar Expo Router');
const files = [
  'build/fork/getPathFromState.js',
  'build/fork/getPathFromState-forks.js',
  'build/react-navigation/core/getPathFromState.js',
  'build/react-navigation/core/getStateFromPath.js',
];
const before = 'const queryString = __importStar(require("query-string"));';
const after = 'const queryString = require("query-string").default;';
for (const file of files) {
  const filename = path.join(root, file);
  const source = fs.readFileSync(filename, 'utf8');
  if (source.includes(after)) continue;
  assert.equal(source.split(before).length, 2, 'Import inesperado: ' + file);
  fs.writeFileSync(filename, source.replace(before, after));
}
