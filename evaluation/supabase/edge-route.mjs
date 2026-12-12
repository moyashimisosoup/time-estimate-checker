// Supabase Edge routing boundary; no credentials, imports or live DB access.
// Provider strips /functions/v1 and retains the function slug (official routing docs).
export function stagingEdgeRoute(handler){
 if(typeof handler!=="function")throw Error("gateway required");
 return async request=>{
  const url=new URL(request.url);
  const match=/^\/tec-staging-sync\/v3\/(push|pull)$/.exec(url.pathname);
  if(!match||url.search||url.hash)return new Response(JSON.stringify({error:"not_found"}),{status:404,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin"}});
  url.pathname="/v3/"+match[1];
  return handler(new Request(url,request));
 };
}
