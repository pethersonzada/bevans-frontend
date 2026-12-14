import assert from 'node:assert/strict';
const env=process.env;
assert.match(env.APPROVED_SHA||'',/^[a-f0-9]{40}$/);
assert.equal(env.APPROVED_SHA,env.BEVANS_STAGING_EXPECTED_SHA);
const origin=(raw)=>{const u=new URL(raw);assert.equal(u.protocol,'https:');assert.equal(u.username+u.password+u.search+u.hash,'');assert.equal(u.pathname,'/');assert.match(u.hostname,/(staging|homolog|preview|(?:^|[.-])qa(?:[.-]|$)|-git-)/i);assert.notEqual(u.hostname,'bevans-webapp.vercel.app');return u.origin;};
const web=origin(env.BEVANS_STAGING_WEB_URL),api=origin(env.BEVANS_STAGING_API_URL);
assert.equal(web,origin(env.APPROVED_WEB));assert.equal(api,origin(env.APPROVED_API));assert.notEqual(web,api);
console.log('Gate local: SHA e origens aprovadas; isolamento depende da atestação do responsável.');
