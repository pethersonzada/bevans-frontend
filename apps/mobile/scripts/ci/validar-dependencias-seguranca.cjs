const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const lock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));
const expected = {
  "@grpc/grpc-js": "1.14.7",
  "ua-parser-js": "1.0.42",
};

assert.equal(manifest.overrides["@firebase/firestore"]["@grpc/grpc-js"], expected["@grpc/grpc-js"]);
assert.equal(manifest.overrides["ua-parser-js"], expected["ua-parser-js"]);
for (const [name, version] of Object.entries(expected)) {
  assert.equal(lock.packages[`node_modules/${name}`]?.version, version, `${name}: lockfile divergente`);
}
assert.equal(lock.packages[""].overrides["ua-parser-js"], expected["ua-parser-js"]);
console.log("Versões de segurança e lockfile conferidos.");
