// Isolated staging deployment canary. Deliberately disabled, no imports,
// database connection, environment reads, request-body reads, or logging.
// Deploy with verify_jwt=true. This endpoint cannot enable synchronization.
Deno.serve(() => new Response(JSON.stringify({error:"pilot_not_enabled"}), {
  status: 503,
  headers: {"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}
}));
