export const dynamic='force-dynamic';
export function GET(){
 const commitSha=process.env.VERCEL_GIT_COMMIT_SHA||process.env.BEVANS_BUILD_SHA||'';
 const environment=['production','preview','development'].includes(process.env.VERCEL_ENV)?process.env.VERCEL_ENV:'unknown';
 return Response.json({commit:/^[a-f0-9]{40}$/.test(commitSha)?commitSha:null,environment},{headers:{'Cache-Control':'no-store, max-age=0','X-Robots-Tag':'noindex, nofollow, noarchive'}});
}
