// F1 League - send-notifications
// Delivers everything waiting in the notification_queue table, as push messages and emails.
// The database wakes this up (every 5 minutes, and straight away for test messages).
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import nodemailer from 'npm:nodemailer@6.9.14';

const MAX_TRIES = 3;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

Deno.serve(async (req) => {
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: cfg, error: cfgErr } = await sb.from('notif_config').select('*').eq('id', 1).single();
  if (cfgErr || !cfg) { console.error('Cannot read notif_config:', cfgErr?.message); return new Response('Server setup problem: ' + (cfgErr?.message || 'no settings row'), { status: 500 }); }
  if (!cfg.secret || req.headers.get('x-notify-secret') !== cfg.secret) return new Response('Not allowed', { status: 401 });

  // Email setup (optional). Works with a Gmail "app password" or any other SMTP service.
  const smtpUser = Deno.env.get('SMTP_USER'), smtpPass = Deno.env.get('SMTP_PASS');
  const from = Deno.env.get('SMTP_FROM') || (smtpUser ? `Pitwall <${smtpUser}>` : '');
  const mailer = smtpUser && smtpPass
    ? nodemailer.createTransport({
        host: Deno.env.get('SMTP_HOST') || 'smtp.gmail.com',
        port: Number(Deno.env.get('SMTP_PORT') || 465),
        secure: Number(Deno.env.get('SMTP_PORT') || 465) === 465,
        auth: { user: smtpUser, pass: smtpPass },
      })
    : null;

  webpush.setVapidDetails('mailto:' + (smtpUser || 'noreply@f1league.app'), cfg.vapid_public, cfg.vapid_private);

  // Claim a batch so two runs never send the same message twice.
  const { data: waiting } = await sb.from('notification_queue').select('id').eq('status', 'pending').lt('attempts', MAX_TRIES).order('id').limit(200);
  const ids = (waiting || []).map((r) => r.id);
  if (!ids.length) return Response.json({ sent: 0 });
  const { data: rows } = await sb.from('notification_queue')
    .update({ status: 'sending', claimed_at: new Date().toISOString() }).in('id', ids).eq('status', 'pending').select('*');

  // Reply-To: the admin of the league the message belongs to (race messages), else the recipient's league
  const replyCache = new Map<string, string | null>();
  async function replyFor(row: any): Promise<string | undefined> {
    const key = row.race_id ? 'r' + row.race_id : 'o' + row.owner_id;
    if (!replyCache.has(key)) {
      let email: string | null = null;
      try {
        if (row.race_id) {
          const { data } = await sb.from('races').select('seasons(leagues(admin_email))').eq('id', row.race_id).maybeSingle();
          email = (data as any)?.seasons?.leagues?.admin_email ?? null;
        }
        if (!email) {
          const { data } = await sb.from('league_members').select('leagues(admin_email)').eq('user_id', row.owner_id).order('league_id');
          email = ((data as any[]) || []).map((x) => x.leagues?.admin_email).find((e) => !!e) ?? null;
        }
      } catch (_e) { /* fall back to the default */ }
      replyCache.set(key, email);
    }
    return replyCache.get(key) || Deno.env.get('REPLY_TO') || undefined;
  }

  let sent = 0, failed = 0;
  for (const row of rows || []) {
    const tries = row.attempts + 1;
    let status = 'sent', error: string | null = null;
    try {
      if (row.channel === 'push') {
        const { data: subs } = await sb.from('push_subscriptions').select('*').eq('owner_id', row.owner_id);
        if (!subs?.length) { status = 'skipped'; error = 'No device is signed up for push'; }
        else {
          const payload = JSON.stringify({ title: row.title, body: row.body, url: row.url, tag: row.kind === 'announcement' ? 'announce-' + row.id : row.race_id ? (row.kind === 'results' ? 'results-' : 'race-') + row.race_id : 'test' });
          let ok = 0, lastErr = '';
          for (const s of subs) {
            try {
              await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: 'high' });
              ok++;
            } catch (e: any) {
              if (e?.statusCode === 404 || e?.statusCode === 410) await sb.from('push_subscriptions').delete().eq('id', s.id);   // device is gone
              else lastErr = e?.statusCode ? `push service said ${e.statusCode}` : String(e?.message || e);
            }
          }
          if (!ok) { if (lastErr) throw new Error(lastErr); status = 'skipped'; error = 'The device had been removed'; }
        }
      } else {
        if (!mailer) { status = 'skipped'; error = 'Email is not set up yet (see the setup steps)'; }
        else {
          const link = cfg.app_url ? cfg.app_url.replace(/\/$/, '') + '/' + (row.url.startsWith('#') ? row.url : '#/picks') : '';
          await mailer.sendMail({
            from, to: row.to_address, subject: row.title,
            ...((await replyFor(row)) ? { replyTo: await replyFor(row) } : {}),
            text: row.body + (link ? '\n\nOpen the app: ' + link : ''),
            html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;background:#1A1C20;color:#E8E9EB;border-radius:10px;padding:22px">
              <div style="font-size:12px;letter-spacing:2px;color:#C8452D;font-weight:700">F1 LEAGUE</div>
              <h2 style="margin:8px 0 10px">${esc(row.title)}</h2><p style="font-size:16px;line-height:1.5;margin:0 0 18px">${esc(row.body)}</p>
              ${link ? `<a href="${esc(link)}" style="display:inline-block;background:#C8452D;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:8px">${row.kind === 'results' ? 'See the results' : row.kind === 'driver_change' ? 'Check my picks' : row.kind === 'announcement' ? 'Open the app' : 'Make my picks'}</a>` : ''}
              <p style="font-size:12px;color:#8A8F98;margin:18px 0 0">You can turn these emails off in the app under Profile.</p></div>`,
          });
        }
      }
    } catch (e: any) {
      status = tries >= MAX_TRIES ? 'failed' : 'pending';
      error = String(e?.message || e).slice(0, 300);
    }
    if (status === 'sent') sent++; else if (status === 'failed') failed++;
    await sb.from('notification_queue').update({ status, error, attempts: tries, sent_at: status === 'sent' ? new Date().toISOString() : null }).eq('id', row.id);
  }
  return Response.json({ sent, failed });
});
