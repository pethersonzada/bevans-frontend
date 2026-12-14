export const dynamic='force-dynamic';
export function GET(){
 const commitSha=process.env.VERCEL_GIT_COMMIT_SHA||process.env.BEVANS_BUILD_SHA||'';
 const channel=process.env.VERCEL_ENV==='production'?'stable':'preview';
 return Response.json({commitSha:/^[a-f0-9]{40}$/.test(commitSha)?commitSha:null,channel},{headers:{'Cache-Control':'no-store, max-age=0','X-Robots-Tag':'noindex, nofollow, noarchive'}});
}
