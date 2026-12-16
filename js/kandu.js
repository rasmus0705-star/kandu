/* Kandu – fælles hjælpere til alle sider.
   Afhænger af: config.js (window.KANDU_CONFIG) og supabase-js (window.supabase). */
(function () {
  'use strict';

  const TZ = 'Europe/Copenhagen';
  const K = {};

  // ---------- Supabase ------------------------------------------------

  K.configured = function () {
    const c = window.KANDU_CONFIG || {};
    return !!(c.supabaseUrl && c.supabaseKey && !/INDSÆT/.test(c.supabaseKey));
  };

  // persist=true: opretteren (husker login). persist=false: deltager (altid anonym).
  K.client = function (persist) {
    const c = window.KANDU_CONFIG;
    return window.supabase.createClient(c.supabaseUrl, c.supabaseKey, {
      auth: persist
        ? { persistSession: true, autoRefreshToken: true, storageKey: 'kandu-auth' }
        : { persistSession: false, autoRefreshToken: false, storageKey: 'kandu-anon' },
    });
  };

  K.errMsg = function (err) {
    if (!err) return 'Noget gik galt. Prøv igen.';
    const m = err.message || String(err);
    if (/Invalid login credentials/i.test(m)) return 'Forkert email eller kode.';
    if (/Email not confirmed/i.test(m)) return 'Emailen er ikke bekræftet endnu.';
    if (/kandu_participants_name_uq|duplicate key/i.test(m)) return 'Der er allerede en deltager med det navn.';
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Ingen forbindelse. Tjek internettet og prøv igen.';
    if (/JWT|jwt|session/i.test(m)) return 'Du er blevet logget ud. Log ind igen.';
    return m;
  };

  // ---------- Push-beskeder -------------------------------------------

  K.pushConfigured = function () {
    const c = window.KANDU_CONFIG || {};
    return !!(c.vapidPublicKey && !/INDSÆT/.test(c.vapidPublicKey));
  };

  K.functionsUrl = (name) => window.KANDU_CONFIG.supabaseUrl.replace(/\/$/, '') + '/functions/v1/' + name;

  // Beder Edge Function sende de beskeder, der skal sendes nu (fx "alle har svaret").
  // Fejler stille: beskeden kommer så med den daglige kørsel i stedet.
  K.kickPush = function () {
    if (!K.pushConfigured()) return;
    try {
      fetch(K.functionsUrl('kandu-push'), { method: 'POST', mode: 'no-cors', keepalive: true, body: '{}' }).catch(() => {});
    } catch (e) { /* ignorer */ }
  };

  K.b64uToBytes = function (s) {
    const pad = '='.repeat((4 - (s.length % 4)) % 4);
    const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  };

  // ---------- Små DOM-hjælpere ---------------------------------------

  K.esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  K.$ = (sel, root) => (root || document).querySelector(sel);
  K.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  K.html = function (str) {
    const t = document.createElement('template');
    t.innerHTML = str.trim();
    return t.content.firstElementChild;
  };

  let toastTimer;
  K.toast = function (msg, kind) {
    let el = document.getElementById('kandu-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'kandu-toast';
      el.className = 'toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.dataset.kind = kind || 'ok';
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  };

  K.copy = async function (text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (e2) { /* ignorer */ }
      ta.remove();
    }
    K.toast(okMsg || 'Kopieret');
  };

  // ---------- Datoer og tider ----------------------------------------

  const WD_LONG = ['søndag', 'mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag'];
  const WD_SHORT = ['søn', 'man', 'tir', 'ons', 'tor', 'fre', 'lør'];
  const MON_LONG = ['januar', 'februar', 'marts', 'april', 'maj', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'december'];
  const MON_SHORT = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

  K.parseDay = function (day) {
    const [y, m, d] = String(day).slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d);
  };

  K.toDayStr = function (date) {
    const p = (n) => String(n).padStart(2, '0');
    return date.getFullYear() + '-' + p(date.getMonth() + 1) + '-' + p(date.getDate());
  };

  K.todayStr = function () { return K.toDayStr(new Date()); };

  K.cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // "Torsdag 15. januar" (+ årstal når det er et andet år og mere end ca. et halvt år væk)
  K.fmtDayLong = function (day, withYear) {
    const d = K.parseDay(day);
    const now = new Date();
    const farAway = Math.abs(d - now) > 160 * 24 * 3600 * 1000;
    const showYear = withYear || (d.getFullYear() !== now.getFullYear() && farAway);
    return K.cap(WD_LONG[d.getDay()]) + ' ' + d.getDate() + '. ' + MON_LONG[d.getMonth()] +
      (showYear ? ' ' + d.getFullYear() : '');
  };

  // "tor 15. jan"
  K.fmtDayShort = function (day) {
    const d = K.parseDay(day);
    return WD_SHORT[d.getDay()] + ' ' + d.getDate() + '. ' + MON_SHORT[d.getMonth()];
  };

  K.dayParts = function (day) {
    const d = K.parseDay(day);
    return { wd: WD_SHORT[d.getDay()], d: d.getDate(), m: MON_SHORT[d.getMonth()] };
  };

  // "19:00" -> "19.00"
  K.fmtClock = (t) => (t ? String(t).slice(0, 5).replace(':', '.') : '');

  // "kl. 19.00–21.00" / "kl. 19.00" / ""
  K.fmtTime = function (opt) {
    if (!opt || !opt.start_time) return '';
    return 'kl. ' + K.fmtClock(opt.start_time) + (opt.end_time ? '–' + K.fmtClock(opt.end_time) : '');
  };

  K.fmtOption = function (opt, withYear) {
    const t = K.fmtTime(opt);
    return K.fmtDayLong(opt.day, withYear) + (t ? ' ' + t : '');
  };

  K.finalDateHtml = function (opt, withYear) {
    return `<p class="when"><span>${K.esc(K.fmtDayLong(opt.day, withYear))}</span>${opt.start_time
      ? `<span class="final-time">${K.esc(K.fmtTime(opt))}</span>` : ''}</p>`;
  };

  // Lokal tid i Danmark -> UTC Date (håndterer sommer-/vintertid)
  K.zonedToUtc = function (y, mo, d, h, mi) {
    const guess = Date.UTC(y, mo - 1, d, h, mi);
    const offsetAt = (ts) => {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
      }).formatToParts(new Date(ts)).reduce((a, p) => (a[p.type] = p.value, a), {});
      const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
      return asUtc - ts;
    };
    let ts = guess - offsetAt(guess);
    ts = guess - offsetAt(ts);
    return new Date(ts);
  };

  // ---------- Optælling -----------------------------------------------

  // Returnerer { byOption: {id: {yes, maybe, no, yesNames, maybeNames}}, answered, missing, best: [ids] }
  K.tally = function (poll) {
    const byOption = {};
    poll.options.forEach((o) => {
      byOption[o.id] = { yes: 0, maybe: 0, no: 0, yesNames: [], maybeNames: [] };
    });
    const answered = [];
    const missing = [];
    poll.participants.forEach((p) => {
      if (!p.answered_at) { missing.push(p); return; }
      answered.push(p);
      poll.options.forEach((o) => {
        const s = (p.answers || {})[o.id] || 'no';
        const t = byOption[o.id];
        t[s]++;
        if (s === 'yes') t.yesNames.push(p.name);
        if (s === 'maybe') t.maybeNames.push(p.name);
      });
    });
    let best = [];
    let bestScore = 0;
    poll.options.forEach((o) => {
      const t = byOption[o.id];
      const score = t.yes * 1000 + t.maybe;
      if (score > bestScore) { best = [o.id]; bestScore = score; }
      else if (score === bestScore && score > 0) best.push(o.id);
    });
    return { byOption, answered, missing, best };
  };

  K.deadlinePassed = (poll) => !!poll.deadline && K.todayStr() > String(poll.deadline).slice(0, 10);

  // ---------- Links ---------------------------------------------------

  K.pageUrl = function (page, params) {
    const u = new URL(page, window.location.href);
    u.search = '';
    u.hash = '';
    Object.entries(params || {}).forEach(([k, v]) => u.searchParams.set(k, v));
    return u.toString();
  };

  const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

  function shortPollLink(key, page, id) {
    if (!UUID.test(id)) return K.pageUrl(page, { id });
    const bytes = id.replace(/-/g, '').match(/../g).map((pair) => parseInt(pair, 16));
    const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return K.pageUrl('./', { [key]: token });
  }

  K.answerLink = (pollId) => shortPollLink('s', 'svar.html', pollId);
  K.calendarLink = (pollId) => shortPollLink('k', 'kalender.html', pollId);

  K.shortLinkTarget = function (search) {
    const params = new URLSearchParams(search);
    if (params.has('recovery') || params.has('code') || params.has('error')) return null;
    const key = params.has('s') ? 's' : params.has('k') ? 'k' : null;
    if (!key) return null;
    const page = key === 's' ? 'svar.html' : 'kalender.html';
    const token = params.get(key);
    if (!/^[\w-]{21}[AQgw]$/.test(token) || (params.has('s') && params.has('k'))) return K.pageUrl(page);
    const hex = Array.from(K.b64uToBytes(token), (byte) => byte.toString(16).padStart(2, '0')).join('');
    const id = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
    return K.pageUrl(page, { id });
  };

  // Gmail-konto valgt under Indstillinger (tom = browserens standardkonto)
  K.gmailAccount = '';

  K.gmailUrl = function ({ bcc, subject, body }) {
    const q = new URLSearchParams();
    if (K.gmailAccount) q.set('authuser', K.gmailAccount);
    q.set('view', 'cm');
    q.set('fs', '1');
    if (bcc && bcc.length) q.set('bcc', bcc.join(','));
    q.set('su', subject || '');
    q.set('body', body || '');
    return 'https://mail.google.com/mail/?' + q.toString();
  };

  K.mailtoUrl = function ({ bcc, subject, body }) {
    const parts = [];
    if (bcc && bcc.length) parts.push('bcc=' + bcc.map(encodeURIComponent).join(','));
    parts.push('subject=' + encodeURIComponent(subject || ''));
    parts.push('body=' + encodeURIComponent(body || ''));
    return 'mailto:?' + parts.join('&');
  };

  // ---------- Mailtekster ---------------------------------------------

  const mailSignoff = (poll) => poll.sender_name ? 'Hilsen ' + poll.sender_name : 'Hilsen';

  K.mails = {
    invite(poll) {
      const lines = ['Hej', '', 'Jeg prøver at finde en dato til ' + poll.title + (poll.location ? ' (' + poll.location + ')' : '') + '.', ''];
      lines.push('Tryk på linket, find dit navn og sæt kryds ved de datoer, du kan:');
      lines.push(K.answerLink(poll.id), '');
      if (poll.deadline) lines.push('Svar gerne senest ' + K.fmtDayLong(poll.deadline).toLowerCase() + '.', '');
      lines.push(mailSignoff(poll));
      return { subject: 'Hvornår kan du? ' + poll.title, body: lines.join('\n') };
    },
    reminder(poll) {
      const lines = ['Hej', '', 'Jeg mangler stadig dit svar til ' + poll.title + '. Det tager kun et øjeblik:', K.answerLink(poll.id), ''];
      if (poll.deadline) lines.push('Fristen er ' + K.fmtDayLong(poll.deadline).toLowerCase() + '.', '');
      lines.push(mailSignoff(poll));
      return { subject: 'Påmindelse: Hvornår kan du? ' + poll.title, body: lines.join('\n') };
    },
    final(poll, opt) {
      const lines = ['Hej', '', 'Tak for jeres svar. Datoen til ' + poll.title + ' er fundet:', '', K.fmtOption(opt, true)];
      if (poll.location) lines.push(poll.location);
      lines.push('', 'Tilføj den til din kalender:', K.calendarLink(poll.id), '', mailSignoff(poll));
      return { subject: poll.title + ': ' + K.fmtDayLong(opt.day).toLowerCase() + (opt.start_time ? ' ' + K.fmtTime(opt) : ''), body: lines.join('\n') };
    },
  };

  // Mailpanel med knapper. recipients: [{name, email}]. link: det der kopieres med "Kopiér link".
  function copyFormattedLink(body, link, linkText) {
    const url = new URL(link);
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Invalid mail link');
    const anchor = `<a href="${K.esc(url.href)}">${K.esc(linkText)}</a>`;
    const html = body.split(link).map((part) => K.esc(part).replace(/\n/g, '<br>')).join(anchor);
    return navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob([`<div>${html}</div>`], { type: 'text/html' }),
      'text/plain': new Blob([body], { type: 'text/plain' }),
    })]);
  }

  K.mailPanel = function ({ recipients, subject, body, link, linkLabel, linkText = 'Svar på afstemningen', note }) {
    const withMail = recipients.filter((r) => r.email);
    const without = recipients.filter((r) => !r.email);
    const bcc = withMail.map((r) => r.email);
    const richClipboard = typeof navigator.clipboard?.write === 'function' && typeof ClipboardItem === 'function';
    const el = K.html(`
      <div class="mailpanel">
        ${note ? `<p class="mailpanel-note">${K.esc(note)}</p>` : ''}
        <div class="btnrow">
          <a class="btn btn-primary" target="_blank" rel="noopener" data-act="gmail">Åbn i Gmail</a>
          <a class="btn" data-act="mailto">Åbn i mailprogram</a>
          <button type="button" class="btn" data-act="link">${K.esc(linkLabel || 'Kopiér link')}</button>
        </div>
        ${richClipboard ? `<p class="mailpanel-note small">I Gmail indsætter du mailteksten i skrivefeltet med Ctrl+V eller Cmd+V.</p>
        <p class="small" role="status" data-mail-feedback hidden></p>
        <a class="btn btn-sm" target="_blank" rel="noopener" data-open-draft hidden>Åbn Gmail-kladden</a>` : ''}
        <details class="mail-more">
          <summary class="btn btn-sm btn-quiet">Mere</summary>
          <div class="btnrow">
            <button type="button" class="btn btn-sm" data-act="text">Kopiér tekst</button>
            ${richClipboard ? '<button type="button" class="btn btn-sm" data-act="rich">Kopiér mail med klikbart link</button><button type="button" class="btn btn-sm" data-act="url">Kopiér webadresse</button>' : ''}
            ${bcc.length ? '<button type="button" class="btn btn-sm" data-act="emails">Kopiér adresser</button>' : ''}
          </div>
        </details>
        <p class="mailpanel-to">${bcc.length
          ? 'Sendes som BCC til ' + bcc.length + (bcc.length === 1 ? ' person' : ' personer') + '.'
          : 'Ingen deltagere har en email. Send linket på anden måde.'}
          ${without.length ? '<br>Uden email: ' + K.esc(without.map((r) => r.name).join(', ')) + '. Send dem linket selv.' : ''}</p>
      </div>`);
    const gmail = K.$('[data-act=gmail]', el);
    gmail.href = K.gmailUrl({ bcc, subject, body });
    const copyLink = K.$('[data-act=link]', el);
    if (richClipboard) {
      const feedback = K.$('[data-mail-feedback]', el);
      const openDraft = K.$('[data-open-draft]', el);
      const showFeedback = (message) => {
        feedback.textContent = message;
        feedback.hidden = false;
      };
      gmail.addEventListener('click', async (event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
        event.preventDefault();
        if (gmail.getAttribute('aria-busy') === 'true') return;
        gmail.setAttribute('aria-busy', 'true');
        let draftUrl = gmail.href;
        try {
          await copyFormattedLink(body, link, linkText);
          draftUrl = K.gmailUrl({ bcc, subject });
          showFeedback('Mailen er kopieret. Klik i skrivefeltet i Gmail, og indsæt teksten.');
        } catch {
          showFeedback('Kandu kunne ikke kopiere den formaterede mail. Gmail-kladden bruger den synlige adresse.');
        } finally {
          gmail.removeAttribute('aria-busy');
        }
        openDraft.href = draftUrl;
        const draft = window.open('about:blank', '_blank');
        openDraft.hidden = Boolean(draft);
        if (draft) {
          draft.opener = null;
          draft.location.replace(draftUrl);
        }
      });
      K.$('[data-act=rich]', el).addEventListener('click', async () => {
        try {
          await copyFormattedLink(body, link, linkText);
          showFeedback('Mailen er kopieret. Indsæt den i dit mailprogram med Ctrl+V eller Cmd+V.');
        } catch {
          showFeedback('Kandu kunne ikke kopiere den formaterede mail. Du kan stadig vælge Kopiér tekst.');
        }
      });
      K.$('[data-act=url]', el).addEventListener('click', () => K.copy(link, 'Webadressen er kopieret'));
      copyLink.addEventListener('click', async () => {
        try {
          await copyFormattedLink(link, link, linkText);
          K.toast(`Linket «${linkText}» er kopieret`);
        } catch {
          await K.copy(link, 'Webadressen er kopieret');
        }
      });
    } else {
      copyLink.addEventListener('click', () => K.copy(link, 'Webadressen er kopieret'));
    }
    K.$('[data-act=mailto]', el).href = K.mailtoUrl({ bcc, subject, body });
    K.$('[data-act=text]', el).addEventListener('click', () => K.copy(subject + '\n\n' + body, 'Teksten er kopieret'));
    const em = K.$('[data-act=emails]', el);
    if (em) em.addEventListener('click', () => K.copy(bcc.join(', '), 'Adresserne er kopieret'));
    return el;
  };

  // ---------- Kalender -------------------------------------------------

  K.calendarEvent = function (poll, opt) {
    const [y, mo, d] = String(opt.day).slice(0, 10).split('-').map(Number);
    const details = [poll.description || '', 'Afstemning: ' + K.answerLink(poll.id)].filter(Boolean).join('\n\n');
    const ev = { uid: poll.id + '@kandu', title: poll.title, location: poll.location || '', details };
    if (!opt.start_time) {
      const next = new Date(y, mo - 1, d + 1);
      ev.allDay = true;
      ev.startDay = String(opt.day).slice(0, 10);
      ev.endDay = K.toDayStr(next);
      return ev;
    }
    const [sh, sm] = opt.start_time.split(':').map(Number);
    ev.allDay = false;
    ev.start = K.zonedToUtc(y, mo, d, sh, sm);
    if (opt.end_time) {
      const [eh, em] = opt.end_time.split(':').map(Number);
      let end = K.zonedToUtc(y, mo, d, eh, em);
      if (end <= ev.start) end = new Date(end.getTime() + 24 * 3600 * 1000); // slutter efter midnat
      ev.end = end;
    } else {
      ev.end = new Date(ev.start.getTime() + 2 * 3600 * 1000); // standard: 2 timer
    }
    return ev;
  };

  const utcStamp = (dt) => dt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

  K.googleCalUrl = function (ev) {
    const dates = ev.allDay
      ? ev.startDay.replace(/-/g, '') + '/' + ev.endDay.replace(/-/g, '')
      : utcStamp(ev.start) + '/' + utcStamp(ev.end);
    const q = new URLSearchParams({ action: 'TEMPLATE', text: ev.title, dates, details: ev.details, location: ev.location, ctz: TZ });
    return 'https://calendar.google.com/calendar/render?' + q.toString();
  };

  K.outlookCalUrl = function (ev) {
    const q = new URLSearchParams({
      path: '/calendar/action/compose', rru: 'addevent', subject: ev.title,
      body: ev.details, location: ev.location,
    });
    if (ev.allDay) {
      q.set('allday', 'true');
      q.set('startdt', ev.startDay);
      q.set('enddt', ev.endDay);
    } else {
      q.set('startdt', ev.start.toISOString());
      q.set('enddt', ev.end.toISOString());
    }
    return 'https://outlook.live.com/calendar/0/deeplink/compose?' + q.toString();
  };

  const icsEsc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const icsFold = (line) => {
    const out = [];
    let rest = line;
    while (rest.length > 60) { out.push(rest.slice(0, 60)); rest = ' ' + rest.slice(60); }
    out.push(rest);
    return out.join('\r\n');
  };

  K.icsText = function (ev) {
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kandu//DA', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      'UID:' + ev.uid,
      'DTSTAMP:' + utcStamp(new Date()),
    ];
    if (ev.allDay) {
      lines.push('DTSTART;VALUE=DATE:' + ev.startDay.replace(/-/g, ''));
      lines.push('DTEND;VALUE=DATE:' + ev.endDay.replace(/-/g, ''));
    } else {
      lines.push('DTSTART:' + utcStamp(ev.start));
      lines.push('DTEND:' + utcStamp(ev.end));
    }
    lines.push('SUMMARY:' + icsEsc(ev.title));
    if (ev.location) lines.push('LOCATION:' + icsEsc(ev.location));
    if (ev.details) lines.push('DESCRIPTION:' + icsEsc(ev.details));
    lines.push('END:VEVENT', 'END:VCALENDAR');
    return lines.map(icsFold).join('\r\n') + '\r\n';
  };

  K.icsBlobUrl = function (ev) {
    return URL.createObjectURL(new Blob([K.icsText(ev)], { type: 'text/calendar;charset=utf-8' }));
  };

  // Tre knapper: Google, Outlook, .ics (iPhone/Mac/andre)
  K.calButtons = function (poll, opt) {
    const ev = K.calendarEvent(poll, opt);
    const slug = poll.title.toLowerCase().replace(/[^a-z0-9æøå]+/g, '-').replace(/^-|-$/g, '') || 'kandu';
    const el = K.html(`
      <div>
        <div class="calbtns">
          <a class="btn btn-primary" target="_blank" rel="noopener" data-cal="google">Google Kalender</a>
          <a class="btn" target="_blank" rel="noopener" data-cal="outlook">Outlook / Hotmail</a>
          <a class="btn" data-cal="ics" download="${K.esc(slug)}.ics">iPhone, Mac og andre</a>
        </div>
        <p class="small muted" style="margin-top:10px">Gmail eller Android: vælg Google Kalender. iPhone: vælg iPhone, og tryk derefter på filen for at tilføje den.</p>
      </div>`);
    K.$('[data-cal=google]', el).href = K.googleCalUrl(ev);
    K.$('[data-cal=outlook]', el).href = K.outlookCalUrl(ev);
    K.$('[data-cal=ics]', el).href = K.icsBlobUrl(ev);
    return el;
  };

  // ---------- Svar-oversigt (matrix) ----------------------------------

  const MARK = {
    yes: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.3L19 7"/></svg>',
    maybe: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.2 9.2a2.9 2.9 0 1 1 3.9 2.7c-.7.3-1.1.9-1.1 1.6v.6"/><path d="M12 17.6v.1"/></svg>',
    no: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 12h8"/></svg>',
  };
  K.MARK = MARK;
  const LABEL = { yes: 'Kan', maybe: 'Måske', no: 'Kan ikke' };
  K.LABEL = LABEL;

  // opts: { meId, finalId, showEmail, overdue }
  K.matrixHtml = function (poll, opts) {
    opts = opts || {};
    const t = K.tally(poll);
    const cols = poll.options;
    const head = cols.map((o) => {
      const p = K.dayParts(o.day);
      const cls = [o.id === opts.finalId ? 'is-final' : '', !opts.finalId && t.best.includes(o.id) ? 'is-best' : ''].join(' ');
      return `<th scope="col" class="${cls}"><span class="mx-wd">${p.wd}</span><span class="mx-d">${p.d}</span><span class="mx-m">${p.m}</span>${o.start_time ? `<span class="mx-t">${K.fmtClock(o.start_time)}</span>` : ''}</th>`;
    }).join('');
    const rows = poll.participants.map((p) => {
      const me = p.id === opts.meId ? ' is-me' : '';
      const noneFit = p.answered_at && cols.length && cols.every((o) => ((p.answers || {})[o.id] || 'no') === 'no');
      const name = `<span class="mx-name">${K.esc(p.name)}${p.id === opts.meId ? ' <em>(dig)</em>' : ''}</span>` +
        (noneFit ? '<span class="mx-nonefit">Kan ingen af datoerne</span>' : '') +
        (p.comment ? `<span class="mx-comment">${K.esc(p.comment)}</span>` : '') +
        (opts.showEmail && p.email ? `<span class="mx-email">${K.esc(p.email)}</span>` : '');
      const cells = cols.map((o) => {
        if (!p.answered_at) return '<td class="c-none"><span class="sr">Ikke svaret</span></td>';
        const s = (p.answers || {})[o.id] || 'no';
        return `<td class="c-${s}" title="${LABEL[s]}">${MARK[s]}<span class="sr">${LABEL[s]}</span></td>`;
      }).join('');
      return `<tr class="${p.answered_at ? '' : 'is-missing'}${me}"><th scope="row">${name}${p.answered_at ? '' : '<span class="mx-missing">Mangler svar</span>'}</th>${cells}</tr>`;
    }).join('');
    const foot = cols.map((o) => {
      const c = t.byOption[o.id];
      return `<td><strong>${c.yes}</strong>${c.maybe ? `<span class="mx-maybe">+${c.maybe}</span>` : ''}</td>`;
    }).join('');
    return `
      ${cols.length > 2 ? '<p class="matrix-scroll-hint small muted">Stryg til siden for at se alle datoer →</p>' : ''}
      <div class="matrix-wrap${opts.overdue ? ' is-overdue' : ''}" tabindex="0" role="region" aria-label="Svar fordelt på datoer">
        <table class="matrix">
          <thead><tr><th scope="col" class="mx-corner"><span class="sr">Navn</span></th>${head}</tr></thead>
          <tbody>${rows || `<tr><th scope="row" class="mx-empty" colspan="${cols.length + 1}">Ingen deltagere endnu.</th></tr>`}</tbody>
          <tfoot><tr><th scope="row">Kan <span class="mx-maybe">+måske</span></th>${foot}</tr></tfoot>
        </table>
      </div>`;
  };

  // ---------- Logo -----------------------------------------------------

  K.logoSvg = '<svg class="logo-mark" viewBox="0 0 32 32" aria-hidden="true"><rect x="3" y="5" width="26" height="24" rx="5"/><path class="logo-rings" d="M10 3v5M22 3v5"/><path class="logo-tick" d="M9.5 18l4.5 4.5 9-10"/></svg>';

  window.K = K;
})();
