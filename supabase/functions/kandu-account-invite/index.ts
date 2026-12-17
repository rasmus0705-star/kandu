import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': 'https://rasmus0705-star.github.io',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const invitePage = 'https://rasmus0705-star.github.io/kandu/index.html?invite=1';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function invitationUrl(token: string): string {
  const oldUrl = new URL(invitePage);
  if (!/^[0-9a-f]{56}$/.test(token)) {
    oldUrl.hash = new URLSearchParams({ token_hash: token }).toString();
    return oldUrl.href;
  }
  const bytes = token.match(/../g)!.map((pair) => parseInt(pair, 16));
  const compact = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const url = new URL('./', invitePage);
  url.hash = 'i=' + compact;
  return url.href;
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return json({ error: 'Ugyldig handling.' }, 405);

  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return json({ error: 'Log ind for at godkende anmodninger.' }, 401);

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) return json({ error: 'Log ind igen.' }, 401);

  const { data: admin, error: adminError } = await supabase.from('kandu_account_admins')
    .select('user_id').eq('user_id', user.id).maybeSingle();
  if (adminError) return json({ error: 'Kunne ikke kontrollere adgang.' }, 500);
  if (!admin) return json({ error: 'Du har ikke adgang til at godkende anmodninger.' }, 403);

  const input = await request.json().catch(() => null);
  if (typeof input?.requestId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.requestId)) {
    return json({ error: 'Vælg en gyldig anmodning.' }, 400);
  }
  const { data: accountRequest, error: readError } = await supabase.from('kandu_account_requests')
    .select('email').eq('id', input.requestId).maybeSingle();
  if (readError) return json({ error: 'Kunne ikke hente anmodningen.' }, 500);
  if (!accountRequest) return json({ error: 'Anmodningen findes ikke længere.' }, 404);

  const { data, error } = await supabase.auth.admin.generateLink({
    type: 'invite',
    email: accountRequest.email,
    options: { redirectTo: invitePage },
  });
  if (error?.code === 'user_already_exists' || error?.code === 'email_exists') {
    return json({ error: 'E-mailadressen har allerede en konto. Personen kan logge ind på Kandu.' }, 409);
  }
  if (error || !data?.properties?.hashed_token) {
    return json({ error: 'Kunne ikke oprette et invitationslink. Prøv igen senere.' }, 502);
  }

  const issuedAt = new Date().toISOString();
  const { error: saveError } = await supabase.from('kandu_account_requests')
    .update({ link_issued_at: issuedAt }).eq('id', input.requestId);
  return json({ link: invitationUrl(data.properties.hashed_token), issuedAt, tracked: !saveError });
});
