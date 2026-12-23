import { createClient } from '@supabase/supabase-js';
import { sendNotification } from 'web-push';

export const runtime = 'nodejs';

// Adresu odběru zapisuje klient, takže server smí volat jen skutečné push služby prohlížečů.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*notify\.windows\.com)$/;

/**
 * Pošle parťákovi notifikaci o zprávě. Běží pod tokenem odesílatele (žádný service-role klíč)
 * a text si čte z databáze, takže nejde poslat nic, co není skutečnou zprávou v chatu.
 */
export async function POST(req: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!url || !key || !pub || !priv) return Response.json({ error: 'push_not_configured' }, { status: 501 });
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const { messageId } = await req.json().catch(() => ({}));
  if (typeof messageId !== 'string') return Response.json({ error: 'bad_request' }, { status: 400 });

  const sb = createClient(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: auth } = await sb.auth.getUser(token);
  if (!auth.user) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const { data: msg, error } = await sb.from('messages').select('kind, body, card, media:message_media(kind), sender:profiles!sender_id(display_name)')
    .eq('id', messageId).eq('sender_id', auth.user.id).maybeSingle();
  if (error) return Response.json({ error: error.message }, { status: 502 });
  if (!msg) return Response.json({ error: 'not_found' }, { status: 404 });

  const name = (msg.sender as unknown as { display_name: string }).display_name;
  const text = msg.body || (msg.card ? `${msg.card.title}: ${msg.card.detail}` : msg.media.some((m) => m.kind === 'video') ? 'Poslané video' : 'Poslaná fotka');
  const payload = JSON.stringify({
    title: msg.kind === 'ping' ? `${name} potřebuje nakopnout` : name,
    body: text.length > 180 ? `${text.slice(0, 179)}…` : text,
    tag: msg.kind === 'ping' ? 'ping' : 'chat', url: '/?tab=chat',
  });

  const vapidDetails = { subject: process.env.VAPID_SUBJECT || `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'example.com'}`, publicKey: pub, privateKey: priv };
  const { data: targets } = await sb.rpc('partner_push_targets') as { data: { endpoint: string; p256dh: string; auth: string }[] | null };
  const results = await Promise.all((targets ?? []).filter((t) => PUSH_HOSTS.test(new URL(t.endpoint).hostname)).map(async (t) => {
    try {
      await sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, payload,
        { vapidDetails, TTL: 24 * 3600, urgency: msg.kind === 'ping' ? 'high' : 'normal', timeout: 8000 });
      return true;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await sb.rpc('drop_partner_push_target', { p_endpoint: t.endpoint }); // odinstalovaná appka
      return false;
    }
  }));
  return Response.json({ sent: results.filter(Boolean).length });
}
