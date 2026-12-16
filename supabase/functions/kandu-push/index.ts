// Kandu – sender push-beskeder til opretteren.
//
// Kaldes (se supabase/kandu-push-setup.sql):
//   * af databasen (trigger via pg_net), når det sidste svar i en afstemning gemmes -> "alle har svaret"
//   * af pg_cron hver morgen -> "svarfristen er overskredet"
//   * af deltagersiden efter et svar, som reserve (gør ingen skade, hvis beskeden allerede er sendt)
//   * af opretter-appen med {"test": true} og brugerens login -> prøvebesked til brugerens egne enheder
//
// Funktionen kan kaldes af alle (JWT-verificering skal være slået FRA), men den sender kun
// beskeder, som databasen siger er "due", og hver besked kun én gang. Et ekstra kald gør derfor ingen skade.
//
// Hemmeligheder (Supabase -> Edge Functions -> Secrets), lavet med:  npx web-push generate-vapid-keys
//   KANDU_VAPID_PUBLIC_KEY    den offentlige nøgle (samme som vapidPublicKey i config.js)
//   KANDU_VAPID_PRIVATE_KEY   den private nøgle
//   KANDU_VAPID_CONTACT       fx mailto:dig@gmail.com
// SUPABASE_URL og service-nøglen stilles automatisk til rådighed af Supabase.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { generateRequestDetails } from 'npm:web-push-neo@0.1.2';

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const env = (k: string): string => Deno.env.get(k) ?? '';

function serviceKey(): string {
  try {
    const keys = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}');
    if (keys.default) return keys.default;
  } catch (_e) { /* ældre projekt */ }
  return env('SUPABASE_SERVICE_ROLE_KEY');
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

type Sub = { endpoint: string; p256dh: string; auth: string };
type Payload = { title: string; body: string; url: string; tag: string };

// deno-lint-ignore no-explicit-any
async function sendAll(db: any, subs: Sub[], payload: Payload): Promise<number> {
  let ok = 0;
  const gone: string[] = [];
  await Promise.all(subs.map(async (s) => {
    try {
      // Krypteret med aes128gcm (RFC 8291) og signeret med VAPID (RFC 8292) – virker også på iPhone
      const r = await generateRequestDetails(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
        {
          vapidDetails: {
            subject: env('KANDU_VAPID_CONTACT') || 'mailto:kandu@example.com',
            publicKey: env('KANDU_VAPID_PUBLIC_KEY'),
            privateKey: env('KANDU_VAPID_PRIVATE_KEY'),
          },
          TTL: 86400,
          urgency: 'normal',
        },
      );
      const res = await fetch(r.endpoint, { method: r.method, headers: r.headers, body: r.body });
      if (res.status === 404 || res.status === 410) gone.push(s.endpoint); // enheden er afmeldt
      else if (res.ok) ok++;
      else console.error('push fejlede', res.status, await res.text());
    } catch (e) {
      console.error('push fejl', e);
    }
  }));
  if (gone.length) await db.from('kandu_push_subscriptions').delete().in('endpoint', gone);
  return ok;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Brug POST' }, 405);
  if (!env('KANDU_VAPID_PUBLIC_KEY') || !env('KANDU_VAPID_PRIVATE_KEY')) {
    return json({ error: 'KANDU_VAPID_PUBLIC_KEY / KANDU_VAPID_PRIVATE_KEY mangler i Edge Function Secrets' }, 500);
  }

  let input: { test?: boolean } = {};
  try { input = JSON.parse((await req.text()) || '{}'); } catch (_e) { input = {}; }

  const db = createClient(env('SUPABASE_URL'), serviceKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Prøvebesked til den indloggede brugers egne enheder
  if (input.test) {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const { data, error } = await db.auth.getUser(token);
    if (error || !data?.user) return json({ error: 'Log ind for at sende en prøvebesked' }, 401);
    const { data: subs } = await db.from('kandu_push_subscriptions')
      .select('endpoint, p256dh, auth').eq('user_id', data.user.id);
    const sent = await sendAll(db, subs ?? [], {
      title: 'Kandu', body: 'Prøvebesked: beskeder virker på denne enhed.', url: 'index.html', tag: 'kandu-test',
    });
    return json({ sent, devices: (subs ?? []).length });
  }

  // Beskeder der skal sendes nu
  const { data: due, error } = await db.rpc('kandu_push_due');
  if (error) return json({ error: error.message }, 500);

  let sent = 0;
  for (const d of (due ?? [])) {
    const msg = d.kind === 'all'
      ? { title: 'Alle har svaret', body: `${d.title}: alle ${d.n} har svaret. Tryk for at vælge datoen.` }
      : { title: 'Svarfristen er overskredet', body: `${d.title}: ${d.n_answered} af ${d.n} har svaret. Mangler: ${d.missing}.` };
    sent += await sendAll(db, d.subscriptions ?? [], { ...msg, url: `index.html#/a/${d.poll_id}`, tag: `kandu-${d.poll_id}` });
  }
  return json({ due: (due ?? []).length, sent });
});
