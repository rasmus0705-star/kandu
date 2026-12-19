/* Kandu – opretterens side (index.html).
   Visninger (hash-routing):
     (ikke logget ind)  velkomst + login
     #/                 Mine afstemninger
     #/ny               Ny afstemning
     #/a/<id>           Én afstemning: status, svar, påmind, vælg dato, rediger */
(function () {
  'use strict';

  const shortTarget = K.shortLinkTarget(location.search);
  if (shortTarget) {
    location.replace(shortTarget);
    return;
  }

  const app = K.$('#app');
  const esc = K.esc;

  if (!K.configured()) {
    app.innerHTML = `<div class="panel center-note"><h1>Kandu mangler opsætning</h1>
      <p>Indsæt Supabase-adresse og nøgle i <code>config.js</code>. Se IMPLEMENTERING.md.</p></div>`;
    return;
  }

  if (!window.supabase) {
    app.innerHTML = `<div class="panel center-note"><h1>Ingen forbindelse</h1>
      <p>Kandu skal bruge internet. Tjek forbindelsen, og prøv igen.</p>
      <p style="margin-top:16px"><button type="button" class="btn btn-primary" onclick="location.reload()">Prøv igen</button></p></div>`;
    return;
  }

  // ---------- App (PWA) – kun for opretteren ----------

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    K.toast('Kandu er installeret');
    K.$$('[data-install]').forEach((b) => b.remove());
    K.$$('.install-guide').forEach((g) => g.remove());
  });

  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ua = navigator.userAgent;
  const isIOS = () => /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  function installButtonHtml() {
    return isStandalone() ? '' : '<button type="button" class="btn" data-install aria-expanded="false">Hent appen</button>';
  }

  const SHARE_ICON = '<svg class="share-ico" viewBox="0 0 24 24" aria-label="Del"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11v8a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-8"/></svg>';

  function installGuideHtml() {
    let steps;
    if (isIOS()) {
      steps = `<ol>
        <li>Tryk på Del-knappen ${SHARE_ICON} i Safari.</li>
        <li>Vælg <strong>Føj til hjemmeskærm</strong>. Ligger den ikke i listen, så rul ned.</li>
        <li>Tryk <strong>Tilføj</strong>.</li>
      </ol>
      <p class="small muted">Bruger du Chrome på iPhone, ligger Del-knappen i adresselinjen. Første gang du åbner appen, skal du logge ind igen.</p>`;
    } else if (/Android/i.test(ua)) {
      steps = `<ol>
        <li>Åbn browserens menu <strong>⋮</strong> øverst til højre.</li>
        <li>Vælg <strong>Installér app</strong> eller <strong>Føj til startskærm</strong>.</li>
      </ol>`;
    } else if (/Firefox/i.test(ua)) {
      steps = '<p>Firefox kan ikke installere apps. Åbn siden i Chrome, Edge eller Safari, og tryk på Hent appen der.</p>';
    } else if (/Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua)) {
      steps = '<ol><li>Vælg <strong>Arkiv</strong> i menulinjen.</li><li>Vælg <strong>Føj til Dock</strong>.</li></ol>';
    } else if (/Edg\//.test(ua)) {
      steps = '<p>Vælg <strong>⋯ → Flere værktøjer → Apps → Installér dette websted som en app</strong>. Bekræft, når Edge viser navnet <strong>Kandu</strong>.</p>';
    } else {
      steps = `<ol>
        <li>Klik på installér-ikonet i højre side af adresselinjen,</li>
        <li>eller åbn browserens menu og vælg <strong>Installér Kandu</strong>.</li>
      </ol>
      <p class="small muted">Står der allerede "Åbn i Kandu", er appen installeret.</p>`;
    }
    return `<section class="panel install-guide" hidden>
      <h2>Hent Kandu som app</h2>
      <p class="muted" style="margin:4px 0 12px">Så ligger dine afstemninger på hjemmeskærmen og åbner uden browser.</p>
      ${steps}
    </section>`;
  }

  function wireInstall(root) {
    const btn = K.$('[data-install]', root);
    const guide = K.$('.install-guide', root);
    if (!btn || !guide) return;
    btn.addEventListener('click', async () => {
      if (typeof navigator.install === 'function') {
        btn.disabled = true;
        try {
          await navigator.install();
          return;
        } catch (error) {
          if (error.name === 'AbortError') return;
          guide.hidden = true;
        } finally {
          btn.disabled = false;
        }
      } else if (installPrompt) {
        const p = installPrompt;
        installPrompt = null;
        p.prompt();
        await p.userChoice.catch(() => null);
        return;
      }
      guide.hidden = !guide.hidden;
      btn.setAttribute('aria-expanded', String(!guide.hidden));
      if (!guide.hidden) guide.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  // Supabase fjerner fragmentet, når klienten har læst mailens link.
  const searchParams = new URLSearchParams(location.search);
  const authFragment = new URLSearchParams(location.hash.slice(1));
  const shortInvite = authFragment.get('i');
  let invitePage = searchParams.get('invite') === '1' || shortInvite !== null;
  let inviteToken = authFragment.get('token_hash') || '';
  // Supabase's 28-byte token is encoded in base64url on new links.
  if (shortInvite !== null) {
    inviteToken = /^[A-Za-z0-9_-]{37}[AQgw]$/.test(shortInvite)
      ? Array.from(K.b64uToBytes(shortInvite), (byte) => byte.toString(16).padStart(2, '0')).join('')
      : '';
  }
  let inviteUserId = null;
  let inviteSubmitting = false;
  let recoveryPage = searchParams.get('recovery') === '1' || authFragment.get('type') === 'recovery';
  let recoveryFailed = [searchParams, authFragment].some((params) => params.has('error') || params.has('error_code'));
  const sb = K.client(true);
  let recoveryEmail = '';
  let user = null;
  let refreshTimer = null;
  let editOpen = false;

  // ---------- Opstart og routing ----------

  async function init() {
    sb.auth.onAuthStateChange((event, session) => {
      const before = user ? user.id : null;
      user = session ? session.user : null;
      if (invitePage && inviteSubmitting) return;
      if (event === 'PASSWORD_RECOVERY' && user) {
        recoveryPage = true;
        recoveryFailed = false;
        route();
      } else if ((user ? user.id : null) !== before) route();
    });
    const { data } = await sb.auth.getSession();
    user = data.session ? data.session.user : null;
    K.$('#logout').addEventListener('click', async () => {
      await sb.auth.signOut({ scope: 'local' });
      location.hash = '';
      route();
    });
    window.addEventListener('hashchange', route);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && current.refresh) current.refresh();
    });
    route();
  }

  const current = { refresh: null };

  function route() {
    clearInterval(refreshTimer);
    current.refresh = null;
    const bar = K.$('#topbar-user');
    bar.hidden = !user;
    if (user) K.$('#user-email').textContent = user.email || '';
    window.scrollTo(0, 0);

    if (invitePage) {
      bar.hidden = true;
      return viewAcceptInvite();
    }
    if (recoveryPage) {
      bar.hidden = true;
      return viewChangePassword();
    }
    if (!user && location.hash === '#/glemt-kode') return viewForgotPassword();
    if (!user && location.hash === '#/bed-om-adgang') return viewRequestAccount();
    if (!user) return viewWelcome();
    const h = location.hash;
    if (h === '#/skift-kode') return viewChangePassword();
    if (h === '#/kontoanmodninger') return viewAccountRequests();
    if (h === '#/ny') return viewCreate();
    const copy = h.match(/^#\/kopier\/([0-9a-f-]{36})$/i);
    if (copy) return viewCopy(copy[1]);
    const m = h.match(/^#\/a\/([0-9a-f-]{36})$/i);
    if (m) return viewPoll(m[1]);
    return viewList();
  }

  // ---------- Velkomst ----------

  function sheetHtml() {
    const cols = [['tor', '15. jan'], ['man', '19. jan'], ['ons', '21. jan'], ['fre', '23. jan']];
    const rows = [
      ['Bo', ['y', '', 'y', 'm']],
      ['Karin', ['', 'y', 'y', '']],
      ['Ole', ['y', 'y', 'y', '']],
      ['Hanne', ['m', '', 'y', 'y']],
    ];
    let i = 0;
    const tick = '<path d="M5 12.5l4.2 4.3L19 7"/>';
    const q = '<path d="M9.2 9.2a2.9 2.9 0 1 1 3.9 2.7c-.7.3-1.1.9-1.1 1.6v.6"/><path d="M12 17.6v.1"/>';
    const body = rows.map(([name, marks]) => `<tr><th scope="row">${name}</th>${marks.map((m) => {
      if (!m) return '<td></td>';
      const svg = `<svg viewBox="0 0 24 24" class="draw ${m === 'm' ? 'm-maybe' : ''}" style="--i:${i++}" aria-label="${m === 'y' ? 'kan' : 'måske'}">${m === 'y' ? tick : q}</svg>`;
      return `<td>${svg}</td>`;
    }).join('')}</tr>`).join('');
    return `
      <figure class="sheet" style="--n:${i}" aria-label="Eksempel på en afstemning">
        <p class="sheet-title">Bestyrelsesmøde</p>
        <div class="sheet-grid">
          <table>
            <colgroup><col class="namecol"><col><col><col><col></colgroup>
            <thead><tr><th></th>${cols.map(([wd, d]) => `<th>${wd}<b>${d.split('.')[0]}.</b>${d.split(' ')[1]}</th>`).join('')}</tr></thead>
            <tbody>${body}</tbody>
          </table>
          <span class="best-ring" style="--col:2" aria-hidden="true"></span>
        </div>
        <figcaption class="sheet-caption">Onsdag den 21. kan alle fire.</figcaption>
      </figure>`;
  }

  function viewWelcome() {
    document.title = 'Kandu – hvornår kan du?';
    app.innerHTML = `
      <section class="hero">
        <div class="hero-copy">
          <h1>Hvornår kan du?</h1>
          <p class="hero-lede">Foreslå nogle datoer, send ét link, og se med det samme, hvem der kan. Så slipper I for mails frem og tilbage.</p>
        </div>
        <div class="hero-sheet">${sheetHtml()}</div>
        <div class="login-wrap">
          <form class="login panel stack-sm" id="login" novalidate>
            <h2>Log ind</h2>
            <label class="field"><span class="field-label">Email</span>
              <input type="email" name="email" autocomplete="username" required></label>
            <label class="field"><span class="field-label">Kode</span>
              <input type="password" name="password" autocomplete="current-password" required></label>
            <p class="form-error" hidden></p>
            <button class="btn btn-primary btn-big" type="submit">Log ind</button>
            <a class="login-recovery" href="#/glemt-kode">Glemt kode?</a>
            <a class="btn" href="#/bed-om-adgang">Bed om et oprettelseslink</a>
            <p class="login-note">Er du inviteret til en afstemning, skal du ikke logge ind. Brug linket, du har fået.</p>
          </form>
        </div>
      </section>
      <ol class="steps">
        <li><span class="n">1</span><h3>Foreslå datoer</h3><p>Skriv de datoer, der passer, og hvem der skal med.</p></li>
        <li><span class="n">2</span><h3>Del svarlinket</h3><p>Kopiér linket, og indsæt det i en mail eller besked. Deltagerne svarer uden login.</p></li>
        <li><span class="n">3</span><h3>Se hvem der kan</h3><p>Svarene kommer ind med det samme. Vælg datoen, og send den med et kalenderlink.</p></li>
      </ol>`;

    const form = K.$('#login');
    K.$('a[href="#/glemt-kode"]', form).addEventListener('click', () => {
      recoveryEmail = form.elements.email.value.trim();
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = K.$('.form-error', form);
      const btn = K.$('button[type=submit]', form);
      err.hidden = true;
      const email = form.email.value.trim();
      const password = form.password.value;
      if (!email || !password) { err.textContent = 'Skriv din email og kode.'; err.hidden = false; return; }
      btn.disabled = true;
      btn.textContent = 'Logger ind …';
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) {
        err.textContent = K.errMsg(error);
        err.hidden = false;
        btn.disabled = false;
        btn.textContent = 'Log ind';
      }
      // Ved succes kalder onAuthStateChange route()
    });
  }

  function viewRequestAccount() {
    document.title = 'Bed om et oprettelseslink – Kandu';
    app.innerHTML = `
      <form class="login login-standalone panel stack-sm" id="request-account">
        <h1>Bed om et oprettelseslink</h1>
        <p>En konto giver dig mulighed for at oprette dine egne afstemninger. En administrator skal godkende din anmodning og sender dig dit personlige link.</p>
        <label class="field"><span class="field-label">Dit navn</span>
          <input type="text" name="name" autocomplete="name" maxlength="60" required>
        </label>
        <label class="field"><span class="field-label">Din e-mail</span>
          <input type="email" name="email" autocomplete="email" maxlength="200" required>
        </label>
        <p class="form-error" role="alert" hidden></p>
        <button class="btn btn-primary" type="submit">Bed om link</button>
        <a class="login-recovery" href="#/">Tilbage til login</a>
      </form>`;
    const form = K.$('#request-account');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const name = form.elements.name.value.trim();
      const email = form.elements.email.value.trim();
      const feedback = K.$('.form-error', form);
      if (!name) {
        feedback.textContent = 'Skriv dit navn.';
        feedback.hidden = false;
        form.elements.name.focus();
        return;
      }
      const button = K.$('button[type=submit]', form);
      button.disabled = true;
      feedback.hidden = true;
      const { error } = await sb.rpc('kandu_request_account', { p_name: name, p_email: email });
      if (!form.isConnected) return;
      if (error) {
        feedback.textContent = 'Anmodningen kunne ikke gemmes. Kontrollér din e-mail, og prøv igen.';
        feedback.hidden = false;
        button.disabled = false;
        return;
      }
      app.innerHTML = `<section class="login login-standalone panel stack-sm">
        <h1>Anmodningen er modtaget</h1>
        <p>Administratoren gennemgår anmodningerne og sender dig et personligt link, hvis du bliver godkendt.</p>
        <a class="btn" href="#/">Tilbage til login</a>
      </section>`;
    });
  }

  function viewAcceptInvite() {
    document.title = 'Opret din Kandu-konto';
    if (!inviteUserId && !/^[A-Za-z0-9_-]{20,128}$/.test(inviteToken)) {
      app.innerHTML = `<section class="login login-standalone panel stack-sm">
        <h1>Oprettelseslinket kan ikke bruges</h1>
        <p>Bed den, der sendte linket, om et nyt.</p>
        <a class="btn" href="./">Tilbage til login</a>
      </section>`;
      return;
    }
    app.innerHTML = `
      <form class="login login-standalone panel stack-sm" id="accept-invite">
        <h1>Opret din Kandu-konto</h1>
        <p>Vælg en adgangskode, så du kan logge ind og oprette dine egne afstemninger.</p>
        <label class="field"><span class="field-label">Adgangskode</span>
          <input type="password" name="password" autocomplete="new-password" minlength="8" required>
          <span class="field-hint">Mindst 8 tegn.</span>
        </label>
        <p class="form-error" role="alert" hidden></p>
        <button class="btn btn-primary" type="submit">Gem kode og åbn Kandu</button>
      </form>`;
    const form = K.$('#accept-invite');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const password = form.elements.password.value;
      const button = K.$('button[type=submit]', form);
      const feedback = K.$('.form-error', form);
      const fail = (message) => { feedback.textContent = message; feedback.hidden = false; };
      button.disabled = true;
      feedback.hidden = true;
      inviteSubmitting = true;
      try {
        if (!inviteUserId) {
          const { data, error } = await sb.auth.verifyOtp({ type: 'invite', token_hash: inviteToken });
          if (error || !data.session || !data.user) return fail('Linket er udløbet eller allerede brugt. Bed afsenderen om et nyt.');
          user = data.user;
          inviteUserId = user.id;
          inviteToken = '';
          history.replaceState(null, '', K.pageUrl('index.html', { invite: '1' }));
        }
        if (user?.id !== inviteUserId) return fail('Åbn invitationen igen i den browser, hvor du vil bruge Kandu.');
        const { error } = await sb.auth.updateUser({ password });
        if (error) return fail(error.code === 'weak_password' ? 'Vælg en stærkere adgangskode.' : 'Koden kunne ikke gemmes. Prøv igen.');
        invitePage = false;
        history.replaceState(null, '', K.pageUrl('index.html'));
        route();
        K.toast('Din konto er klar');
      } catch {
        fail('Kandu kunne ikke færdiggøre oprettelsen. Tjek forbindelsen, og prøv igen.');
      } finally {
        inviteSubmitting = false;
        button.disabled = false;
      }
    });
  }

  function viewForgotPassword() {
    document.title = 'Glemt kode – Kandu';
    app.innerHTML = `
      <form class="login login-standalone panel stack-sm" id="forgot-password">
        <h1>Glemt kode?</h1>
        <p>Indtast din e-mailadresse for at få et link til at vælge en ny kode.</p>
        <label class="field"><span class="field-label">E-mail</span>
          <input type="email" name="email" autocomplete="username" required></label>
        <p class="form-error" role="alert" hidden></p>
        <p role="status" hidden></p>
        <button class="btn btn-primary" type="submit">Send nulstillingslink</button>
        <a class="btn" href="#/">Tilbage til login</a>
      </form>`;
    const form = K.$('#forgot-password');
    form.elements.email.value = recoveryEmail;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const email = form.elements.email.value.trim();
      const button = K.$('button[type=submit]', form);
      const feedback = K.$('[role=status]', form);
      const errorBox = K.$('.form-error', form);
      button.disabled = true;
      feedback.hidden = true;
      errorBox.hidden = true;
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: K.pageUrl('index.html', { recovery: '1' }) });
      if (error && !['user_not_found', 'email_address_not_authorized'].includes(error.code)) {
        errorBox.textContent = error.status === 429
          ? 'Vent lidt, før du beder om et nyt link.'
          : 'Nulstillingslinket kunne ikke sendes. Prøv igen senere.';
        errorBox.hidden = false;
        button.disabled = false;
        return;
      }
      feedback.textContent = 'Hvis e-mailadressen er registreret, får du et nulstillingslink. Tjek også spam.';
      feedback.hidden = false;
    });
  }

  function viewChangePassword() {
    document.title = 'Vælg ny kode – Kandu';
    const requestUrl = K.pageUrl('index.html') + '#/glemt-kode';
    if (!user || (recoveryPage && recoveryFailed)) {
      app.innerHTML = `<section class="login login-standalone panel stack-sm">
        <h1>Linket kan ikke bruges</h1>
        <p>Bed om et nyt nulstillingslink, og åbn det fra mailen.</p>
        <a class="btn btn-primary" href="${esc(requestUrl)}">Bed om et nyt link</a>
      </section>`;
      return;
    }
    app.innerHTML = `
      <form class="login login-standalone panel stack-sm" id="reset-password">
        <h1>Vælg en ny kode</h1>
        <p>Du ændrer koden for <strong>${esc(user.email || '')}</strong>.</p>
        <label class="field"><span class="field-label">Ny kode</span>
          <input type="password" name="password" autocomplete="new-password" minlength="8" required></label>
        <label class="field"><span class="field-label">Gentag ny kode</span>
          <input type="password" name="confirmation" autocomplete="new-password" required></label>
        <p class="form-error" role="alert" hidden></p>
        <button class="btn btn-primary" type="submit">Gem ny kode</button>
        ${recoveryPage ? '' : '<a class="btn" href="#/">Tilbage til mine afstemninger</a>'}
      </form>`;
    const form = K.$('#reset-password');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const password = form.elements.password.value;
      const errorBox = K.$('.form-error', form);
      if (password !== form.elements.confirmation.value) {
        errorBox.textContent = 'De to koder skal være ens.';
        errorBox.hidden = false;
        return;
      }
      const button = K.$('button[type=submit]', form);
      button.disabled = true;
      errorBox.hidden = true;
      const { error } = await sb.auth.updateUser({ password });
      if (error) {
        errorBox.textContent = error.code === 'same_password'
          ? 'Vælg en anden kode end din nuværende kode.'
          : error.code === 'weak_password'
            ? 'Vælg en stærkere kode.'
            : 'Koden kunne ikke gemmes. Prøv igen, eller bed om et nyt nulstillingslink.';
        errorBox.hidden = false;
        button.disabled = false;
        return;
      }
      recoveryPage = false;
      history.replaceState(null, '', K.pageUrl('index.html'));
      route();
      K.toast('Din nye kode er gemt.');
    });
  }

  // ---------- Mine afstemninger ----------

  function statusHtml(p) {
    if (p.final_option) {
      return '<div class="status is-final">Afgjort</div>';
    }
    if (!p.n_participants) return '<div class="status">Ingen deltagere</div>';
    const frac = `<span class="frac">${p.n_answered}/${p.n_participants}</span>`;
    if (p.n_answered >= p.n_participants) return `<div class="status is-done">${frac}Alle har svaret</div>`;
    if (K.deadlinePassed(p)) return `<div class="status is-late">${frac}Fristen er overskredet</div>`;
    return `<div class="status">${frac}har svaret</div>`;
  }

  function rowHtml(p) {
    const day = p.final_option ? p.final_option.day : p.deadline;
    const parts = day ? K.dayParts(day) : null;
    const dateLabel = p.final_option ? 'Valgt dato' : 'Svarfrist';
    const sub = [p.location, p.n_options + (p.n_options === 1 ? ' dato' : ' datoer')].filter(Boolean).map(esc).join(', ');
    return `<li><a class="poll-row" href="#/a/${p.id}">
      <span class="datechip">${parts
        ? `<span class="m">${dateLabel}</span><span class="d">${parts.d}</span><span class="x">${parts.m}</span>`
        : '<span class="x no-deadline">Ingen frist</span>'}</span>
      <div><h3>${esc(p.title)}</h3><p class="sub">${sub}</p></div>
      ${statusHtml(p)}
    </a></li>`;
  }

  async function viewList() {
    document.title = 'Mine afstemninger – Kandu';
    app.innerHTML = '<p class="loading">Henter dine afstemninger …</p>';
    const { data, error } = await sb.rpc('kandu_my_polls');
    if (error) { app.innerHTML = `<div class="panel center-note"><h2>Kunne ikke hente afstemninger</h2><p>${esc(K.errMsg(error))}</p></div>`; return; }
    const polls = data || [];
    const open = polls.filter((p) => !p.final_option_id);
    const today = K.todayStr();
    const upcoming = polls.filter((p) => p.final_option && p.final_option.day >= today)
      .sort((a, b) => a.final_option.day.localeCompare(b.final_option.day));
    const past = polls.filter((p) => p.final_option && p.final_option.day < today)
      .sort((a, b) => b.final_option.day.localeCompare(a.final_option.day));

    if (!polls.length) {
      app.innerHTML = `
        <div class="section-head"><h1>Mine afstemninger</h1><div class="btnrow">${installButtonHtml()}</div></div>
        <div class="stack">
          ${installGuideHtml()}
          <div class="panel empty">
            <h2>Ingen afstemninger endnu</h2>
            <p>Opret den første, og send linket til dem, der skal med.</p>
            <a class="btn btn-primary btn-big" href="#/ny">Ny afstemning</a>
          </div>
          ${settingsHtml()}
        </div>`;
      wireInstall(app);
      wireSettings(app);
      return;
    }
    app.innerHTML = `
      <div class="section-head"><h1>Mine afstemninger</h1>
        <div class="btnrow">${installButtonHtml()}<a class="btn btn-primary" href="#/ny">Ny afstemning</a></div></div>
      <div class="stack">
        ${installGuideHtml()}
        ${open.length ? `<ul class="poll-list">${open.map(rowHtml).join('')}</ul>` : '<p class="muted">Ingen åbne afstemninger.</p>'}
        ${upcoming.length ? `<section><h2 class="section-head">Kommende</h2><ul class="poll-list">${upcoming.map(rowHtml).join('')}</ul></section>` : ''}
        ${past.length ? `<details class="panel edit"><summary><h2>Afholdt (${past.length})</h2></summary><ul class="poll-list">${past.map(rowHtml).join('')}</ul></details>` : ''}
        ${settingsHtml()}
      </div>`;
    wireInstall(app);
    wireSettings(app);
  }

  // ---------- Indstillinger ----------

  let settingsOpen = false;

  function settingsHtml() {
    return `
      <details class="panel edit" id="settings"${settingsOpen ? ' open' : ''}>
        <summary><h2>Indstillinger</h2></summary>
        <form class="edit-block stack-sm" data-sender>
          <h3>Konto</h3>
          <label class="field"><span class="field-label">Afsendernavn</span>
            <input type="text" name="sender" maxlength="60" autocomplete="name" value="${esc(user.user_metadata?.kandu_sender_name || '')}">
            <span class="field-hint">Valgfrit. Navnet vises til deltagere, når de åbner dit svarlink.</span>
          </label>
          <div class="btnrow"><button class="btn btn-primary" type="submit">Gem navn</button>
            <a class="btn" href="#/skift-kode">Skift kode</a>
            <a class="btn" href="#/kontoanmodninger" data-account-admin hidden>Kontoanmodninger</a></div>
        </form>
        ${K.pushConfigured() ? `<div class="edit-block">
          <h3>Beskeder</h3>
          <p class="muted small" style="margin:4px 0 12px">Du får kun besked, når alle har svaret, eller når svarfristen er overskredet, og nogen mangler.</p>
          <div data-push><p class="muted small">Tjekker …</p></div>
        </div>` : ''}
      </details>`;
  }

  function wireSettings(root) {
    const details = K.$('#settings', root);
    if (!details) return;
    details.addEventListener('toggle', () => { settingsOpen = details.open; });
    const adminLink = K.$('[data-account-admin]', details);
    sb.rpc('kandu_is_account_admin').then(({ data }) => { adminLink.hidden = data !== true; });
    renderPush(K.$('[data-push]', details));
    K.$('[data-sender]', details).addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const button = K.$('button[type=submit]', form);
      const name = form.elements.sender.value.trim();
      button.disabled = true;
      const { error } = await sb.auth.updateUser({ data: { kandu_sender_name: name || null } });
      button.disabled = false;
      if (error) return K.toast(K.errMsg(error), 'error');
      form.elements.sender.value = name;
      K.toast(name ? 'Afsendernavnet er gemt' : 'Afsendernavnet er fjernet');
    });

  }

  async function viewAccountRequests() {
    const hash = location.hash;
    document.title = 'Kontoanmodninger – Kandu';
    app.innerHTML = '<p class="loading">Henter anmodninger …</p>';
    const { data: isAdmin } = await sb.rpc('kandu_is_account_admin');
    if (location.hash !== hash || !user) return;
    if (isAdmin !== true) { location.hash = '#/'; return; }
    const { data, error } = await sb.from('kandu_account_requests')
      .select('id, name, email, created_at, link_issued_at')
      .order('link_issued_at', { ascending: true, nullsFirst: true })
      .order('created_at', { ascending: false }).limit(100);
    if (location.hash !== hash || !user) return;
    const requests = data || [];
    app.innerHTML = `
      <div class="narrow">
        <a class="backlink" href="#/">Mine afstemninger</a>
        <section class="panel stack-sm">
          <h1>Kontoanmodninger</h1>
          <p>Godkend de personer, du vil give adgang. Send linket privat til personen, der har bedt om det.</p>
          ${error ? '<p class="form-error">Anmodningerne kunne ikke hentes.</p>' : ''}
          ${!error && !requests.length ? '<p class="muted">Ingen kontoanmodninger endnu.</p>' : ''}
          <ul class="account-requests stack-sm">${requests.map((request) => `
            <li class="stack-sm" data-request-id="${request.id}">
              <div><strong>${esc(request.name)}</strong><p class="muted">${esc(request.email)}</p></div>
              <p class="small muted" data-request-state>${request.link_issued_at ? 'Link oprettet' : 'Afventer godkendelse'}</p>
              <div><button type="button" class="btn" data-approve>${request.link_issued_at ? 'Opret nyt link' : 'Godkend og opret link'}</button></div>
              <p class="small" role="status" hidden></p>
              <div class="stack-sm" data-invite-result hidden>
                <label class="field"><span class="field-label">Personligt oprettelseslink</span><input type="text" readonly></label>
                <div><button type="button" class="btn btn-primary" data-copy-invite>Kopiér oprettelseslink</button></div>
              </div>
            </li>`).join('')}</ul>
        </section>
      </div>`;
    K.$$('[data-request-id]', app).forEach((row) => {
      const approve = K.$('[data-approve]', row);
      const feedback = K.$('[role=status]', row);
      const result = K.$('[data-invite-result]', row);
      const linkInput = K.$('input', result);
      const show = (message) => { feedback.textContent = message; feedback.hidden = false; };
      approve.addEventListener('click', async () => {
        approve.disabled = true;
        const { data, error } = await sb.functions.invoke('kandu-account-invite', {
          body: { requestId: row.dataset.requestId },
        });
        approve.disabled = false;
        if (error || !data?.link) {
          const response = await error?.context?.json?.().catch(() => null);
          show(response?.error || 'Kunne ikke oprette linket. Prøv igen.');
          return;
        }
        K.$('[data-request-state]', row).textContent = 'Link oprettet';
        approve.textContent = 'Opret nyt link';
        linkInput.value = data.link;
        result.hidden = false;
        show(data.tracked ? 'Linket er klar. Kopiér det, og send det til personen.' : 'Linket er klar, selv om listen ikke kunne opdateres.');
      });
      K.$('[data-copy-invite]', row).addEventListener('click', async () => {
        const copied = await K.copyShareLink(linkInput.value, 'Opret din Kandu-konto');
        show(copied ? 'Linket er kopieret. Indsæt det i din egen mail eller besked til personen.' : 'Markér og kopiér adressen i feltet.');
        if (!copied) { linkInput.focus(); linkInput.select(); }
      });
    });
  }

  const withTimeout = (promise, ms) => Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

  function deviceName() {
    const kind = isIOS() ? (/iPad/.test(ua) || navigator.maxTouchPoints > 1 && /Mac/.test(ua) ? 'iPad' : 'iPhone')
      : /Android/i.test(ua) ? 'Android' : 'Computer';
    const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
    return (kind + (browser ? ' – ' + browser : '') + (isStandalone() ? ' (app)' : '')).slice(0, 200);
  }

  async function renderPush(box) {
    if (!box) return;
    if (isIOS() && !isStandalone()) {
      box.innerHTML = '<p>På iPhone og iPad virker beskeder kun i appen. Tryk <strong>Hent appen</strong> øverst, åbn Kandu fra hjemmeskærmen, og slå beskeder til dér.</p>';
      return;
    }
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      box.innerHTML = '<p class="muted">Denne browser kan ikke vise beskeder. Brug Chrome, Edge eller Safari, eller hent appen.</p>';
      return;
    }
    if (Notification.permission === 'denied') {
      box.innerHTML = '<p>Beskeder er blokeret for Kandu i browserens eller telefonens indstillinger. Tillad dem dér, og genindlæs siden.</p>';
      return;
    }
    let reg;
    try { reg = await withTimeout(navigator.serviceWorker.ready, 5000); } catch (e) {
      box.innerHTML = '<p class="muted">Beskeder kunne ikke startes. Genindlæs siden, og prøv igen.</p>';
      return;
    }
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      box.innerHTML = `<p class="push-on">Beskeder er slået til på denne enhed.</p>
        <div class="btnrow" style="margin-top:12px">
          <button type="button" class="btn" data-push-test>Send prøvebesked</button>
          <button type="button" class="btn btn-quiet" data-push-off>Slå fra</button>
        </div>`;
      K.$('[data-push-test]', box).addEventListener('click', sendTestPush);
      K.$('[data-push-off]', box).addEventListener('click', async () => {
        const s = await reg.pushManager.getSubscription();
        if (s) {
          await sb.from('kandu_push_subscriptions').delete().eq('endpoint', s.endpoint);
          await s.unsubscribe().catch(() => {});
        }
        K.toast('Beskeder er slået fra på denne enhed');
        renderPush(box);
      });
    } else {
      box.innerHTML = '<div class="btnrow"><button type="button" class="btn btn-primary" data-push-on>Slå beskeder til på denne enhed</button></div>';
      K.$('[data-push-on]', box).addEventListener('click', async () => {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') { K.toast('Beskeder blev ikke tilladt', 'error'); return renderPush(box); }
        try {
          const s = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: K.b64uToBytes(window.KANDU_CONFIG.vapidPublicKey),
          });
          const j = s.toJSON();
          const { error } = await sb.from('kandu_push_subscriptions').upsert(
            { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, device: deviceName() },
            { onConflict: 'endpoint' });
          if (error) { await s.unsubscribe().catch(() => {}); throw error; }
          K.toast('Beskeder er slået til');
        } catch (err) {
          K.toast('Beskeder kunne ikke slås til: ' + K.errMsg(err), 'error');
        }
        renderPush(box);
      });
    }
  }

  async function sendTestPush() {
    const { data } = await sb.auth.getSession();
    if (!data.session) return K.toast('Log ind igen', 'error');
    try {
      const res = await fetch(K.functionsUrl('kandu-push'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session.access_token, apikey: window.KANDU_CONFIG.supabaseKey },
        body: JSON.stringify({ test: true }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) return K.toast(out.error || 'Prøvebeskeden kunne ikke sendes', 'error');
      if (!out.sent) return K.toast('Ingen enhed modtog beskeden. Slå beskeder fra og til igen.', 'error');
      K.toast(out.sent === 1 ? 'Prøvebesked sendt' : `Prøvebesked sendt til ${out.sent} enheder`);
    } catch (e) {
      K.toast('Prøvebeskeden kunne ikke sendes. Er Edge Function deployet?', 'error');
    }
  }

  // ---------- Deltagerliste: tolk indsat tekst ----------

  const EMAIL_RE = /[^\s<>,;:"'()]+@[^\s<>,;:"'()]+\.[a-z]{2,}/i;

  // Indsæt eksempelvis "Bo, bo@x.dk" eller "Karin Hansen <karin@x.dk>".
  function parsePeople(text) {
    const pieces = [];
    text.split(/\r?\n|;/).forEach((line) => {
      const emails = line.match(new RegExp(EMAIL_RE.source, 'gi')) || [];
      if (emails.length > 1) line.split(',').forEach((s) => pieces.push(s));
      else pieces.push(line);
    });
    return pieces.map((piece) => piece.trim()).filter(Boolean).map((text) => {
      const email = text.match(EMAIL_RE)?.[0] || '';
      const name = (email ? text.replace(email, '') : text).replace(/[<>"]/g, '').replace(/^[\s,]+|[\s,]+$/g, '');
      return { name, email };
    });
  }

  function participantFieldsHtml() {
    return `<div class="stack-sm" data-people-fields>
      <div class="stack-sm" data-people-rows></div>
      <div><button type="button" class="btn" data-add-person>+ Tilføj en deltager</button></div>
      <details>
        <summary>Indsæt en deltagerliste</summary>
        <label class="field"><span class="field-label">Fornavn og e-mail på hver linje</span>
          <textarea rows="3" placeholder="Karin, karin@mail.dk"></textarea>
        </label>
        <button type="button" class="btn btn-sm" data-import-people>Overfør til felterne</button>
      </details>
      <p class="form-error" role="alert" hidden></p>
    </div>`;
  }

  function wireParticipantFields(form, initial = []) {
    const root = K.$('[data-people-fields]', form);
    const rows = K.$('[data-people-rows]', root);
    const error = K.$('.form-error', root);
    const addButton = K.$('[data-add-person]', root);
    const rowValues = () => K.$$('[data-person]', rows).map((row) => {
      const nameInput = K.$('[name=person_name]', row);
      const emailInput = K.$('[name=person_email]', row);
      return { row, nameInput, emailInput, name: nameInput.value.trim(), email: emailInput.value.trim() };
    });
    const addRow = (person = {}, saved = false) => {
      const emailOptional = saved && !person.email;
      const row = K.html(`<div class="participant-row" data-person${emailOptional ? ' data-email-optional' : ''}>
        <label class="field"><span class="field-label">Fornavn</span>
          <input type="text" name="person_name" maxlength="60" value="${esc(person.name || '')}">
        </label>
        <label class="field"><span class="field-label">E-mail${emailOptional ? ' (valgfri)' : ''}</span>
          <input type="email" name="person_email" maxlength="200" value="${esc(person.email || '')}">
        </label>
        <button type="button" class="btn btn-quiet" data-remove-person aria-label="Fjern deltager fra listen">✕</button>
      </div>`);
      rows.appendChild(row);
      return K.$('[name=person_name]', row);
    };
    const addPeople = (people, saved) => {
      if (!people.length) return;
      rowValues().filter((p) => !p.name && !p.email).forEach((p) => p.row.remove());
      let firstIncomplete = null;
      for (const person of people) {
        const name = addRow(person, saved);
        if (!person.name && !firstIncomplete) firstIncomplete = name;
      }
      if (firstIncomplete) firstIncomplete.focus();
    };
    if (initial.length) addPeople(initial, true);
    else addRow();
    addButton.addEventListener('click', () => addRow().focus());
    rows.addEventListener('click', (event) => {
      const button = event.target.closest('[data-remove-person]');
      if (!button) return;
      button.closest('[data-person]').remove();
      if (!rows.firstElementChild) addRow().focus();
      else addButton.focus();
      error.hidden = true;
    });
    const details = K.$('details', root);
    const paste = K.$('textarea', details);
    K.$('[data-import-people]', details).addEventListener('click', () => {
      const people = parsePeople(paste.value);
      if (!people.length) { paste.focus(); return; }
      details.open = false;
      paste.value = '';
      addPeople(people, false);
      if (people.every((person) => person.name)) addButton.focus();
    });

    return {
      addSaved(people) {
        const names = new Set(rowValues().map((p) => p.name.toLowerCase()));
        const fresh = people.filter((p) => !names.has(p.name.toLowerCase()));
        addPeople(fresh, true);
        return fresh.length;
      },
      read() {
        error.hidden = true;
        const invalid = (input, message) => {
          error.textContent = message;
          error.hidden = false;
          input.focus();
          return null;
        };
        const people = [];
        const names = new Set();
        for (const { row, nameInput, emailInput, name, email } of rowValues()) {
          if (!name && !email) continue;
          if (!name || name.includes('@')) return invalid(nameInput, 'Skriv deltagerens fornavn i navnefeltet.');
          if (name.length > 60) return invalid(nameInput, 'Navnet må højst være 60 tegn.');
          if (!email && !row.hasAttribute('data-email-optional')) return invalid(emailInput, `Skriv e-mailadressen til ${name}.`);
          if (emailInput.validity.typeMismatch || email.length > 200) return invalid(emailInput, `Skriv en gyldig e-mailadresse til ${name}.`);
          const key = name.toLowerCase();
          if (names.has(key)) return invalid(nameInput, 'To deltagere har samme navn. Tilføj fx et efternavnsinitial, så de kan kende forskel.');
          names.add(key);
          people.push({ name, email: email.toLowerCase() || null });
        }
        return people;
      },
    };
  }

  // ---------- Ny afstemning ----------

  function optRowHtml(o) {
    o = o || {};
    return `<div class="optrow">
      <input type="date" name="day" value="${esc(o.day || '')}" aria-label="Dato" required>
      <input type="time" name="start" value="${esc(o.start || '')}" aria-label="Fra kl.">
      <input type="time" name="end" value="${esc(o.end || '')}" aria-label="Til kl.">
      <button type="button" class="btn btn-quiet x" data-remove aria-label="Fjern dato">✕</button>
    </div>`;
  }

  function themePickerHtml(value) {
    const selected = K.themeId(value);
    return `
      <fieldset class="theme-picker">
        <legend>Tema</legend>
        <p class="field-hint">Vælg udtryk til afstemningen, svarlinket og kalendersiden.</p>
        <div class="theme-options">
          ${Object.entries(K.themes).map(([id, name]) => `
            <label class="theme-option">
              <input type="radio" name="theme" value="${id}"${id === selected ? ' checked' : ''}>
              <span class="theme-preview" data-theme="${id}" aria-hidden="true"></span>
              <span class="theme-name">${esc(name)}</span>
            </label>`).join('')}
        </div>
      </fieldset>`;
  }

  async function viewCopy(id) {
    const hash = location.hash;
    app.innerHTML = '<p class="loading">Henter afstemningen …</p>';
    const poll = await loadPoll(id, false, hash);
    if (poll) viewCreate(poll);
  }

  function viewCreate(source = null) {
    const title = source ? 'Kopiér afstemning' : 'Ny afstemning';
    document.title = title + ' – Kandu';
    app.innerHTML = `
      <div class="narrow">
        <a class="backlink" href="#/">Mine afstemninger</a>
        <h1>${title}</h1>
        ${source ? '<p class="muted">Vælg nye datoer og eventuelt en ny svarfrist, før du opretter kopien.</p>' : ''}
        <form id="create" class="stack" style="margin-top:20px" novalidate>
          <section class="panel stack-sm">
            <h2>Hvad skal I?</h2>
            <label class="field"><span class="field-label">Titel</span>
              <input type="text" name="title" maxlength="120" placeholder="Fx Bestyrelsesmøde i Lions" required></label>
            <div class="grid-2">
              <label class="field"><span class="field-label">Sted</span>
                <input type="text" name="location" maxlength="200" placeholder="Fx Klubhuset"></label>
              <label class="field"><span class="field-label">Svarfrist</span>
                <input type="date" name="deadline"><span class="field-hint">Valgfri</span></label>
            </div>
            <label class="field"><span class="field-label">Beskrivelse</span>
              <textarea name="description" maxlength="2000" placeholder="Valgfri. Fx dagsorden eller hvad man skal medbringe."></textarea></label>
            ${themePickerHtml(source?.theme)}
          </section>

          <section class="panel">
            <h2>Datoer</h2>
            <p class="muted small" style="margin:4px 0 16px">Tidspunkt er valgfrit. Uden tidspunkt bliver det en heldagsbegivenhed i kalenderen.</p>
            <div class="optrow-head"><span class="h-date">Dato</span><span>Fra kl.</span><span>Til kl.</span><span></span></div>
            <div id="opts">${optRowHtml()}</div>
            <button type="button" class="btn btn-quiet" id="add-opt" style="margin-top:10px">+ Tilføj dato</button>
          </section>

          <section class="panel stack-sm">
            <h2>Deltagere</h2>
            <p class="muted">Du kan tilføje deltagere nu eller lade listen være tom, så alle skriver sig selv på via svarlinket.</p>
            <p class="field-hint">Hvis du tilføjer nogen, udfyld både fornavn og e-mail. Kun du kan se e-mailadresserne.</p>
            <div id="reuse-holder"></div>
            ${participantFieldsHtml()}
          </section>

          <p class="form-error" data-create-error hidden></p>
          <div class="btnrow"><button class="btn btn-primary btn-big" type="submit">Opret afstemning</button>
            <a class="btn btn-big btn-quiet" href="#/">Annullér</a></div>
        </form>
      </div>`;

    const form = K.$('#create');
    const opts = K.$('#opts');
    if (source) {
      form.elements.title.value = source.title;
      form.elements.location.value = source.location || '';
      form.elements.description.value = source.description || '';
    }
    const participants = wireParticipantFields(form, source?.participants);

    K.$('#add-opt').addEventListener('click', () => {
      const rows = K.$$('.optrow', opts);
      const last = rows[rows.length - 1];
      let next = {};
      if (last) {
        const d = last.querySelector('[name=day]').value;
        next = {
          day: d ? K.toDayStr(new Date(K.parseDay(d).getTime() + 36 * 3600 * 1000)) : '',
          start: last.querySelector('[name=start]').value,
          end: last.querySelector('[name=end]').value,
        };
      }
      opts.insertAdjacentHTML('beforeend', optRowHtml(next));
      const added = opts.lastElementChild.querySelector('[name=day]');
      added.focus();
    });
    opts.addEventListener('click', (e) => {
      const b = e.target.closest('[data-remove]');
      if (!b) return;
      if (K.$$('.optrow', opts).length === 1) {
        K.$$('input', b.parentElement).forEach((i) => (i.value = ''));
        return;
      }
      b.parentElement.remove();
    });
    // Genbrug deltagerliste fra en tidligere afstemning
    (async () => {
      const { data } = await sb.rpc('kandu_my_polls');
      const earlier = (data || []).filter((p) => p.n_participants > 0);
      const holder = K.$('#reuse-holder', form);
      if (!earlier.length || !form.isConnected) return;
      holder.innerHTML = `
        <label class="field" style="margin-top:12px"><span class="field-label">Hent deltagere fra en tidligere afstemning</span>
          <select id="reuse">
            <option value="">Vælg afstemning …</option>
            ${earlier.map((p) => `<option value="${p.id}">${esc(p.title)} (${p.n_participants} ${p.n_participants === 1 ? 'deltager' : 'deltagere'})</option>`).join('')}
          </select></label>`;
      K.$('#reuse').addEventListener('change', async (e) => {
        const id = e.target.value;
        if (!id) return;
        const { data: people, error } = await sb.from('kandu_participants').select('name, email').eq('poll_id', id).order('name');
        e.target.value = '';
        if (error) return K.toast(K.errMsg(error), 'error');
        const added = participants.addSaved(people || []);
        if (!added) return K.toast('Deltagerne står allerede på listen');
        K.toast(`${added} ${added === 1 ? 'deltager' : 'deltagere'} hentet`);
      });
    })();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = K.$('[data-create-error]', form);
      const btn = K.$('button[type=submit]', form);
      err.hidden = true;
      const title = form.title.value.trim();
      const options = K.$$('.optrow', opts).map((r) => ({
        day: r.querySelector('[name=day]').value,
        start_time: r.querySelector('[name=start]').value || null,
        end_time: r.querySelector('[name=end]').value || null,
      })).filter((o) => o.day);
      const fail = (msg, focus) => { err.textContent = msg; err.hidden = false; if (focus) focus.focus(); };
      if (!title) return fail('Giv afstemningen en titel.', form.title);
      if (!options.length) return fail('Tilføj mindst én dato.', K.$('[name=day]', opts));
      if (options.some((o) => o.end_time && !o.start_time)) return fail('Skriv et fra-tidspunkt, når der er et til-tidspunkt.');
      const people = participants.read();
      if (!people) return;

      btn.disabled = true;
      btn.textContent = 'Opretter …';
      const { data: id, error } = await sb.rpc('kandu_create_themed_poll', {
        p_title: title,
        p_description: form.description.value,
        p_location: form.location.value,
        p_deadline: form.deadline.value || null,
        p_options: options,
        p_participants: people,
        p_theme: form.elements.theme.value,
      });
      if (error) {
        btn.disabled = false;
        btn.textContent = 'Opret afstemning';
        return fail(K.errMsg(error));
      }
      sessionStorage.setItem('kandu-new', id);
      location.hash = '#/a/' + id;
    });
  }

  // ---------- Én afstemning ----------

  async function viewPoll(id) {
    app.innerHTML = '<p class="loading">Henter afstemningen …</p>';
    const hash = location.hash;
    const poll = await loadPoll(id, false, hash);
    if (!poll) return;
    document.title = poll.title + ' – Kandu';
    const isNew = sessionStorage.getItem('kandu-new') === id;
    sessionStorage.removeItem('kandu-new');

    app.innerHTML = `
      <a class="backlink" href="#/">Mine afstemninger</a>
      <div class="stack">
        <header class="poll-head" id="head"></header>
        <section class="panel" id="invite"></section>
        <div id="live" class="stack"></div>
        <details class="panel edit" id="edit"><summary><h2>Rediger afstemningen</h2></summary><div id="edit-body"></div></details>
      </div>`;

    const edit = K.$('#edit');
    edit.open = editOpen;
    edit.addEventListener('toggle', () => { editOpen = edit.open; });

    renderAll(poll);
    let lastPoll = JSON.stringify(poll);
    if (isNew) {
      K.toast('Afstemningen er oprettet');
      K.$('#invite').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    current.refresh = async () => {
      const fresh = await loadPoll(id, true);
      if (!fresh || location.hash !== hash) return;
      const next = JSON.stringify(fresh);
      if (next === lastPoll) return;
      lastPoll = next;
      renderHead(fresh);
      renderLive(fresh);
      renderInvite(fresh);
    };
    refreshTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && current.refresh) current.refresh();
    }, 30000);
  }

  async function loadPoll(id, quiet, hash = location.hash) {
    const { data, error } = await sb.rpc('kandu_get_poll', { p_poll_id: id });
    if (location.hash !== hash || !user) return null;
    if (error) {
      if (!quiet) app.innerHTML = `<div class="panel center-note"><h2>Kunne ikke hente afstemningen</h2><p>${esc(K.errMsg(error))}</p></div>`;
      return null;
    }
    if (!data || !data.is_owner) {
      if (!quiet) app.innerHTML = `<div class="panel center-note"><h2>Afstemningen findes ikke</h2><p>Den er måske slettet, eller den tilhører en anden bruger.</p><p><a href="#/">Tilbage til dine afstemninger</a></p></div>`;
      return null;
    }
    return data;
  }

  function renderAll(poll) {
    renderHead(poll);
    renderLive(poll);
    renderInvite(poll);
    renderEdit(poll);
  }

  async function reload(pollId) {
    const fresh = await loadPoll(pollId, true);
    if (fresh) renderAll(fresh);
  }

  function renderHead(poll) {
    const meta = [];
    if (poll.location) meta.push(`<span>${esc(poll.location)}</span>`);
    if (poll.deadline) meta.push(`<span>Svarfrist ${esc(K.fmtDayLong(poll.deadline).toLowerCase())}</span>`);
    meta.push(`<a href="${esc(K.answerLink(poll.id))}" target="_blank" rel="noopener">Åbn som deltager</a>`);
    meta.push(`<a href="#/kopier/${poll.id}">Kopiér afstemning</a>`);
    const head = K.$('#head');
    head.dataset.theme = K.themeId(poll.theme);
    head.innerHTML = `
      <h1>${esc(poll.title)}</h1>
      <p class="meta">${meta.join('')}</p>
      ${poll.description ? `<p class="desc">${esc(poll.description)}</p>` : ''}`;
  }

  function finalOption(poll) {
    return poll.options.find((o) => o.id === poll.final_option_id) || null;
  }

  function shareControls({ url, label, buttonText, instructions }) {
    const controls = K.html(`
      <div class="share-controls stack-sm">
        <p class="muted">${esc(instructions)}</p>
        <div><button type="button" class="btn btn-primary">${esc(buttonText)}</button></div>
        <p class="small" role="status" hidden></p>
        <label class="field" hidden><span class="field-label">Markér og kopiér webadressen</span>
          <input type="text" readonly value="${esc(url)}">
        </label>
      </div>`);
    const button = K.$('button', controls);
    const feedback = K.$('[role=status]', controls);
    const fallback = K.$('label', controls);
    button.addEventListener('click', async () => {
      button.disabled = true;
      const copied = await K.copyShareLink(url, label);
      button.disabled = false;
      fallback.hidden = Boolean(copied);
      feedback.hidden = false;
      feedback.textContent = copied === 'formatted'
        ? `«${label}» er kopieret. Indsæt linket i din mail eller besked.`
        : copied ? 'Den korte webadresse er kopieret. Indsæt den i din mail eller besked.'
          : 'Kandu kunne ikke kopiere linket. Du kan kopiere adressen herunder.';
      if (!copied) {
        const address = K.$('input', fallback);
        address.focus();
        address.select();
      }
    });
    return controls;
  }

  function renderLive(poll) {
    const live = K.$('#live');
    const t = K.tally(poll);
    const fin = finalOption(poll);
    const n = poll.participants.length;
    const answered = t.answered.length;

    // Status / valgt dato
    let statusPanel;
    if (fin) {
      statusPanel = K.html(`
        <section class="panel final-card" data-theme="${K.themeId(poll.theme)}">
          <p class="final-tag">Datoen er valgt</p>
          ${K.finalDateHtml(fin)}
          ${poll.location ? `<p class="where">${esc(poll.location)}</p>` : ''}
          <h3>Del den valgte dato</h3>
          <div data-share></div>
          <div class="btnrow" style="margin-top:14px"><button type="button" class="btn btn-sm btn-quiet" data-reopen>Genåbn afstemningen</button></div>
        </section>`);
      K.$('[data-share]', statusPanel).replaceWith(shareControls({
        url: K.calendarLink(poll.id),
        label: 'Tilføj til din kalender',
        buttonText: 'Kopiér kalenderlink',
        instructions: 'Kopiér linket, og sæt det ind i din mail eller besked. Deltagerne kan åbne linket og gemme datoen i deres egen kalender.',
      }));
      K.$('[data-reopen]', statusPanel).addEventListener('click', async () => {
        if (!confirm('Genåbn afstemningen? Deltagerne kan så svare igen, og den valgte dato fjernes.')) return;
        const { error } = await sb.from('kandu_polls').update({ final_option_id: null }).eq('id', poll.id);
        if (error) return K.toast(K.errMsg(error), 'error');
        K.toast('Afstemningen er åbnet igen');
        reload(poll.id);
      });
    } else {
      const pct = n ? Math.round((answered / n) * 100) : 0;
      const late = K.deadlinePassed(poll) && t.missing.length;
      statusPanel = K.html(`
        <section class="panel" id="status">
          ${n ? `
            <p class="status-big">${answered === n ? 'Alle har svaret' : `${answered} af ${n} har svaret`}</p>
            <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${n}" aria-valuenow="${answered}"><span style="width:${pct}%"></span></div>
            ${late ? `<p class="late">Svarfristen er overskredet.</p>` : ''}
            ${t.missing.length ? `<p class="missing">Mangler svar: <strong>${esc(t.missing.map((p) => p.name).join(', '))}</strong></p>
              ${answered || late ? '<p class="small muted">Kopiér svarlinket igen, hvis du vil minde dem om at svare.</p>' : ''}` : ''
            }`
          : `<p class="status-big">Ingen deltagere på listen</p>
             <p class="muted" style="margin-top:6px">Tilføj dem under Rediger, eller send linket. Folk kan selv skrive sig på.</p>`}
        </section>`);
    }

    // Datoer rangeret
    const ranked = poll.options.slice().sort((a, b) => {
      const A = t.byOption[a.id], B = t.byOption[b.id];
      return (B.yes * 1000 + B.maybe) - (A.yes * 1000 + A.maybe) || String(a.day).localeCompare(String(b.day));
    });
    const rankPanel = K.html(`
      <section class="panel">
        <div class="section-head"><h2>Datoer</h2>${answered ? '<span class="muted small">Flest kan øverst</span>' : ''}</div>
        <ol class="rank">${ranked.map((o) => {
          const c = t.byOption[o.id];
          const tot = Math.max(answered, 1);
          const isBest = !fin && t.best.includes(o.id);
          return `<li>
            <div><span class="when">${esc(K.fmtOption(o))}</span>${isBest ? '<span class="best-tag">Flest kan</span>' : ''}${o.id === poll.final_option_id ? '<span class="best-tag" style="color:var(--pen)">Valgt</span>' : ''}</div>
            <div class="count"><strong>${c.yes}</strong> kan${c.maybe ? `, ${c.maybe} måske` : ''}</div>
            <div class="bar" aria-hidden="true"><span class="y" style="width:${(c.yes / tot) * 100}%"></span><span class="m" style="width:${(c.maybe / tot) * 100}%"></span></div>
            ${c.yes || c.maybe ? `<p class="names">${c.yes ? `<span class="lbl">Kan:</span> ${esc(c.yesNames.join(', '))}` : ''}${c.yes && c.maybe ? '&ensp;' : ''}${c.maybe ? `<span class="lbl">Måske:</span> ${esc(c.maybeNames.join(', '))}` : ''}</p>` : ''}
            ${!fin ? `<div style="grid-column:1/-1"><button type="button" class="btn btn-sm" data-choose="${o.id}">Vælg</button></div>` : ''}
          </li>`;
        }).join('')}</ol>
      </section>`);
    K.$$('[data-choose]', rankPanel).forEach((b) => b.addEventListener('click', async () => {
      const o = poll.options.find((x) => x.id === b.dataset.choose);
      if (!confirm(`Vælg ${K.fmtOption(o)}?\n\nAfstemningen lukker, og du kan sende datoen til deltagerne.`)) return;
      const { error } = await sb.from('kandu_polls').update({ final_option_id: o.id }).eq('id', poll.id);
      if (error) return K.toast(K.errMsg(error), 'error');
      K.toast('Datoen er valgt');
      await reload(poll.id);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));

    // Svar-matrix
    const matrixPanel = K.html(`
      <section class="panel">
        <div class="section-head"><h2>Svar</h2></div>
        ${K.matrixHtml(poll, { finalId: poll.final_option_id, showEmail: true, overdue: !fin && K.deadlinePassed(poll) })}
        <p class="legend"><span><i class="l-yes"></i>Kan</span><span><i class="l-maybe"></i>Måske</span><span><i class="l-no"></i>Kan ikke</span><span><i class="l-none"></i>Mangler svar</span></p>
      </section>`);

    const scrollLeft = K.$('.matrix-wrap', live)?.scrollLeft || 0;
    live.replaceChildren(statusPanel, rankPanel, matrixPanel);
    K.$('.matrix-wrap', matrixPanel).scrollLeft = scrollLeft;
  }

  function renderInvite(poll) {
    const box = K.$('#invite');
    if (poll.final_option_id) { box.hidden = true; return; }
    box.hidden = false;
    if (box.dataset.pollId === poll.id) return;
    box.dataset.pollId = poll.id;
    box.replaceChildren(K.html('<h2>Invitér deltagere</h2>'), shareControls({
      url: K.answerLink(poll.id),
      label: 'Svar på afstemningen',
      buttonText: 'Kopiér svarlink',
      instructions: 'Kopiér linket, og sæt det ind i en mail eller besked til deltagerne. De åbner linket, vælger deres navn og svarer på datoerne.',
    }));
  }

  // ---------- Rediger ----------

  function renderEdit(poll) {
    const body = K.$('#edit-body');
    body.innerHTML = `
      <form class="edit-block stack-sm" data-info novalidate>
        <h3>Oplysninger</h3>
        <label class="field"><span class="field-label">Titel</span><input type="text" name="title" maxlength="120" value="${esc(poll.title)}" required></label>
        <div class="grid-2">
          <label class="field"><span class="field-label">Sted</span><input type="text" name="location" maxlength="200" value="${esc(poll.location || '')}"></label>
          <label class="field"><span class="field-label">Svarfrist</span><input type="date" name="deadline" value="${esc(poll.deadline || '')}"></label>
        </div>
        <label class="field"><span class="field-label">Beskrivelse</span><textarea name="description" maxlength="2000">${esc(poll.description || '')}</textarea></label>
        ${themePickerHtml(poll.theme)}
        <div><button class="btn btn-primary" type="submit">Gem oplysninger</button></div>
      </form>

      <div class="edit-block">
        <h3>Datoer</h3>
        <ul class="olist" style="margin-top:10px">${poll.options.map((o) => `
          <li><span>${esc(K.fmtOption(o))}</span><button type="button" class="btn btn-sm btn-danger" data-del-opt="${o.id}">Fjern</button></li>`).join('')}</ul>
        <form data-addopt style="margin-top:14px" novalidate>
          <div class="optrow-head"><span class="h-date">Ny dato</span><span>Fra kl.</span><span>Til kl.</span><span></span></div>
          <div class="optrow">
            <input type="date" name="day" aria-label="Ny dato" required>
            <input type="time" name="start" aria-label="Fra kl.">
            <input type="time" name="end" aria-label="Til kl.">
            <button class="btn btn-primary x" type="submit" aria-label="Tilføj dato">+</button>
          </div>
        </form>
      </div>

      <div class="edit-block">
        <h3>Deltagere</h3>
        <ul class="plist" style="margin-top:10px">${poll.participants.map((p) => `
          <li data-pid="${p.id}">
            <input type="text" name="name" value="${esc(p.name)}" maxlength="60" aria-label="Navn">
            <input type="email" name="email" value="${esc(p.email || '')}" maxlength="200" placeholder="Email" aria-label="Email for ${esc(p.name)}">
            <div class="btnrow">
              <button type="button" class="btn btn-sm" data-save-p>Gem</button>
              ${p.answered_at ? '<button type="button" class="btn btn-sm" data-reset-p>Slet svar</button>' : ''}
              <button type="button" class="btn btn-sm btn-danger" data-del-p>Fjern</button>
            </div>
          </li>`).join('') || '<li class="muted">Ingen deltagere endnu.</li>'}</ul>
        <form data-addpeople style="margin-top:16px" novalidate>
          <h4>Tilføj deltagere</h4>
          ${participantFieldsHtml()}
          <div style="margin-top:10px"><button class="btn btn-primary" type="submit">Gem nye deltagere</button></div>
        </form>
      </div>

      <div class="edit-block">
        <h3>Slet afstemning</h3>
        <p class="muted small" style="margin:4px 0 12px">Afstemningen og alle svar slettes. Det kan ikke fortrydes.</p>
        <button type="button" class="btn btn-danger" data-delete-poll>Slet afstemningen</button>
      </div>`;

    const done = (msg) => { K.toast(msg); reload(poll.id); };
    const fail = (error) => K.toast(K.errMsg(error), 'error');

    K.$('[data-info]', body).addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const title = f.title.value.trim();
      if (!title) return K.toast('Titlen må ikke være tom', 'error');
      const { error } = await sb.from('kandu_polls').update({
        title,
        location: f.location.value.trim() || null,
        description: f.description.value.trim() || null,
        deadline: f.deadline.value || null,
        theme: f.elements.theme.value,
      }).eq('id', poll.id);
      error ? fail(error) : done('Oplysningerne er gemt');
    });

    K.$$('[data-del-opt]', body).forEach((b) => b.addEventListener('click', async () => {
      const o = poll.options.find((x) => x.id === b.dataset.delOpt);
      const t = K.tally(poll).byOption[o.id];
      const warn = t.yes + t.maybe ? `\n\n${t.yes + t.maybe} har sagt kan eller måske til den.` : '';
      if (!confirm(`Fjern ${K.fmtOption(o)}?${warn}`)) return;
      const { error } = await sb.from('kandu_options').delete().eq('id', o.id);
      error ? fail(error) : done('Datoen er fjernet');
    }));

    K.$('[data-addopt]', body).addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      if (!f.day.value) return K.toast('Vælg en dato', 'error');
      if (f.end.value && !f.start.value) return K.toast('Skriv et fra-tidspunkt', 'error');
      const { error } = await sb.from('kandu_options').insert({
        poll_id: poll.id, day: f.day.value, start_time: f.start.value || null, end_time: f.end.value || null,
      });
      error ? fail(error) : done('Datoen er tilføjet');
    });

    K.$$('[data-pid]', body).forEach((li) => {
      const pid = li.dataset.pid;
      const p = poll.participants.find((x) => x.id === pid);
      K.$('[data-save-p]', li).addEventListener('click', async () => {
        const name = K.$('[name=name]', li).value.trim();
        const emailInput = K.$('[name=email]', li);
        const email = emailInput.value.trim().toLowerCase() || null;
        if (!name || name.includes('@')) return K.toast('Skriv deltagerens fornavn i navnefeltet.', 'error');
        if (emailInput.validity.typeMismatch) return K.toast('Skriv en gyldig e-mailadresse.', 'error');
        const { error } = await sb.from('kandu_participants').update({ name, email }).eq('id', pid);
        error ? fail(error) : done('Deltageren er gemt');
      });
      const rs = K.$('[data-reset-p]', li);
      if (rs) rs.addEventListener('click', async () => {
        if (!confirm(`Slet ${p.name}s svar? ${p.name} bliver stående på listen og kan svare igen.`)) return;
        const r1 = await sb.from('kandu_answers').delete().eq('participant_id', pid);
        if (r1.error) return fail(r1.error);
        const r2 = await sb.from('kandu_participants').update({ answered_at: null, comment: null }).eq('id', pid);
        r2.error ? fail(r2.error) : done('Svaret er slettet');
      });
      K.$('[data-del-p]', li).addEventListener('click', async () => {
        if (!confirm(`Fjern ${p.name} fra afstemningen?`)) return;
        const { error } = await sb.from('kandu_participants').delete().eq('id', pid);
        error ? fail(error) : done('Deltageren er fjernet');
      });
    });

    const addForm = K.$('[data-addpeople]', body);
    const newParticipants = wireParticipantFields(addForm);
    addForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const existing = new Set(poll.participants.map((p) => p.name.toLowerCase()));
      const people = newParticipants.read();
      if (!people) return;
      const fresh = people.filter((p) => !existing.has(p.name.toLowerCase()));
      const skipped = people.length - fresh.length;
      if (!fresh.length) return K.toast(skipped ? 'Navnene står allerede på listen' : 'Skriv mindst ét navn', 'error');
      const { error } = await sb.from('kandu_participants').insert(fresh.map((p) => ({ poll_id: poll.id, name: p.name, email: p.email })));
      if (error) return fail(error);
      done(`${fresh.length} tilføjet${skipped ? `, ${skipped} stod der allerede` : ''}`);
    });

    K.$('[data-delete-poll]', body).addEventListener('click', async () => {
      if (!confirm(`Slet "${poll.title}" og alle svar? Det kan ikke fortrydes.`)) return;
      const { error } = await sb.from('kandu_polls').delete().eq('id', poll.id);
      if (error) return fail(error);
      editOpen = false;
      K.toast('Afstemningen er slettet');
      location.hash = '#/';
    });
  }

  init();
})();
