/* Kandu – deltagerens side (svar.html?id=<afstemning>).
   Ingen login. Deltageren vælger sit navn og sætter Kan / Måske / Kan ikke ved hver dato. */
(function () {
  'use strict';

  const app = K.$('#app');
  const esc = K.esc;

  if (!K.configured()) {
    app.innerHTML = '<div class="panel center-note"><h1>Kandu mangler opsætning</h1><p>Se IMPLEMENTERING.md.</p></div>';
    return;
  }

  const pollId = new URLSearchParams(location.search).get('id') || '';
  if (!/^[0-9a-f-]{36}$/i.test(pollId)) {
    app.innerHTML = '<div class="panel center-note"><h1>Linket virker ikke</h1><p>Tjek, at du har hele linket fra mailen, eller bed afsenderen om et nyt.</p></div>';
    return;
  }

  const sb = K.client(false);
  const LS_KEY = 'kandu-me-' + pollId;
  const store = {
    get() { try { return localStorage.getItem(LS_KEY); } catch (e) { return null; } },
    set(v) { try { v ? localStorage.setItem(LS_KEY, v) : localStorage.removeItem(LS_KEY); } catch (e) { /* privat browsing */ } },
  };

  let poll = null;
  let meId = store.get();
  let draft = { answers: {}, comment: '' };
  let dirty = false;
  let wasFinal = null;

  // ---------- Data ----------

  async function load(quiet) {
    const { data, error } = await sb.rpc('kandu_get_poll', { p_poll_id: pollId });
    if (error) {
      if (!quiet) app.innerHTML = `<div class="panel center-note"><h1>Kunne ikke hente afstemningen</h1><p>${esc(K.errMsg(error))}</p></div>`;
      return false;
    }
    if (!data) {
      app.innerHTML = '<div class="panel center-note"><h1>Afstemningen findes ikke</h1><p>Den er måske blevet slettet. Spørg den, der sendte linket.</p></div>';
      return false;
    }
    poll = data;
    if (meId && !me()) { meId = null; store.set(null); }
    if (!dirty) resetDraft();
    return true;
  }

  const me = () => (poll ? poll.participants.find((p) => p.id === meId) : null);

  function resetDraft() {
    const p = me();
    draft = { answers: p && p.answered_at ? Object.assign({}, p.answers) : {}, comment: (p && p.comment) || '' };
    dirty = false;
  }

  // ---------- Visning ----------

  function renderShell() {
    document.title = poll.title + ' – Kandu';
    app.innerHTML = `
      <div class="stack">
        <header class="poll-head" id="head"></header>
        <div id="final"></div>
        <section class="panel" id="me"></section>
        <section class="panel" id="overview"></section>
      </div>`;
    renderHead();
    renderFinal();
    renderMe();
    renderOverview();
  }

  function renderHead() {
    const meta = [];
    if (poll.sender_name) meta.push(`<span>Inviteret af ${esc(poll.sender_name)}</span>`);
    if (poll.location) meta.push(`<span>${esc(poll.location)}</span>`);
    if (poll.deadline && !poll.final_option_id) meta.push(`<span>Svar senest ${esc(K.fmtDayLong(poll.deadline).toLowerCase())}</span>`);
    const head = K.$('#head');
    head.dataset.theme = K.themeId(poll.theme);
    head.innerHTML = `
      <h1>${esc(poll.title)}</h1>
      ${meta.length ? `<p class="meta">${meta.join('')}</p>` : ''}
      ${poll.description ? `<p class="desc">${esc(poll.description)}</p>` : ''}`;
  }

  function renderFinal() {
    const box = K.$('#final');
    const fin = poll.options.find((o) => o.id === poll.final_option_id);
    if (!fin) { box.replaceChildren(); return; }
    const card = K.html(`
      <section class="panel final-card" data-theme="${K.themeId(poll.theme)}">
        <p class="final-tag">Datoen er fundet</p>
        ${K.finalDateHtml(fin, true)}
        ${poll.location ? `<p class="where">${esc(poll.location)}</p>` : ''}
        <h3 style="margin-top:20px">Tilføj til din kalender</h3>
      </section>`);
    card.appendChild(K.calButtons(poll, fin));
    box.replaceChildren(card);
  }

  function renderMe() {
    const box = K.$('#me');
    if (poll.final_option_id) { box.hidden = true; return; }
    box.hidden = false;
    const p = me();

    if (!p) {
      const hasNames = poll.participants.length > 0;
      const doneIcon = '<svg class="done" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.3L19 7"/></svg>';
      box.innerHTML = `
        <h2>${hasNames ? 'Vælg dit navn' : 'Skriv dig på'}</h2>
        <p class="muted" style="margin:4px 0 16px">${hasNames ? 'Tryk på dit navn for at svare på datoerne.' : 'Skriv dit fornavn for at svare på datoerne.'}</p>
        ${hasNames ? `
          <div class="who">${poll.participants.map((x) => `<button type="button" data-pick="${x.id}">${esc(x.name)}${x.answered_at ? doneIcon + '<span class="sr">(har svaret)</span>' : ''}</button>`).join('')}</div>
          <button type="button" class="btn join-toggle" aria-expanded="false" aria-controls="join" data-show-join>+ Jeg står ikke på listen</button>
        ` : ''}
        <form class="join-form stack-sm" id="join"${hasNames ? ' hidden' : ''}>
          <label class="field"><span class="field-label">Dit fornavn</span>
            <input type="text" name="name" maxlength="60" autocomplete="given-name" required>
          </label>
          <p class="form-error" role="alert" hidden></p>
          <div><button class="btn btn-primary" type="submit">Tilføj mit navn og fortsæt</button></div>
        </form>`;
      K.$$('[data-pick]', box).forEach((b) => b.addEventListener('click', () => pick(b.dataset.pick)));
      const form = K.$('#join', box);
      const toggle = K.$('[data-show-join]', box);
      if (toggle) toggle.addEventListener('click', () => {
        form.hidden = !form.hidden;
        toggle.setAttribute('aria-expanded', String(!form.hidden));
        if (!form.hidden) form.elements.name.focus();
      });
      form.addEventListener('submit', join);
      return;
    }

    const segBtn = (o, v) => {
      const on = draft.answers[o.id] === v;
      return `<button type="button" data-o="${o.id}" data-v="${v}" aria-pressed="${on}">${K.MARK[v]}${K.LABEL[v]}</button>`;
    };
    box.innerHTML = `
      <div class="hello">
        <h2>Hej ${esc(p.name)}</h2>
        <button type="button" class="btn btn-sm btn-quiet" data-switch>Ikke ${esc(p.name)}? Skift</button>
      </div>
      <p class="muted" style="margin:4px 0 6px">${p.answered_at ? 'Du har svaret. Du kan rette dit svar herunder.' : 'Vælg Kan, Måske eller Kan ikke ved hver dato. Tryk Gem mit svar, når du er færdig.'}</p>
      <ul class="answers">${poll.options.map((o) => `
        <li>
          <div><div class="when">${esc(K.fmtDayLong(o.day))}</div>${o.start_time ? `<div class="time">${esc(K.fmtTime(o))}</div>` : ''}</div>
          <div class="seg" role="group" aria-label="${esc(K.fmtOption(o))}">${segBtn(o, 'yes')}${segBtn(o, 'maybe')}${segBtn(o, 'no')}</div>
        </li>`).join('')}</ul>
      <div class="nonefit"><button type="button" class="btn btn-sm" data-none>Ingen af datoerne passer</button></div>
      <label class="field" style="margin-top:14px"><span class="field-label">Kommentar</span>
        <input type="text" name="comment" maxlength="300" value="${esc(draft.comment)}" placeholder="Valgfri. Fx: Kan først fra kl. 19.30"></label>
      <div class="savebar">
        <button type="button" class="btn btn-primary btn-big" data-save>${p.answered_at ? 'Gem ændringer' : 'Gem mit svar'}</button>
        <span class="small muted">Datoer uden valg tæller som kan ikke.</span>
      </div>`;

    K.$('[data-switch]', box).addEventListener('click', () => {
      meId = null; store.set(null); resetDraft(); renderMe(); renderOverview();
    });
    K.$$('.seg button', box).forEach((b) => b.addEventListener('click', () => {
      draft.answers[b.dataset.o] = b.dataset.v;
      dirty = true;
      K.$$(`.seg button[data-o="${b.dataset.o}"]`, box).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }));
    K.$('[data-none]', box).addEventListener('click', () => {
      poll.options.forEach((o) => { draft.answers[o.id] = 'no'; });
      dirty = true;
      K.$$('.seg button', box).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === 'no')));
      const c = K.$('[name=comment]', box);
      c.placeholder = 'Skriv gerne, hvornår du kan';
      c.focus();
      K.toast('Alle datoer er sat til Kan ikke. Tryk Gem mit svar.');
    });
    K.$('[name=comment]', box).addEventListener('input', (e) => { draft.comment = e.target.value; dirty = true; });
    K.$('[data-save]', box).addEventListener('click', save);
  }

  function renderOverview() {
    const box = K.$('#overview');
    const t = K.tally(poll);
    const n = poll.participants.length;
    box.innerHTML = `
      <div class="section-head"><h2>Sådan har I svaret</h2>${n ? `<span class="muted small">${t.answered.length} af ${n} har svaret</span>` : ''}</div>
      ${poll.options.length ? K.matrixHtml(poll, { meId, finalId: poll.final_option_id }) : '<p class="muted">Der er ingen datoer endnu.</p>'}
      <p class="legend"><span><i class="l-yes"></i>Kan</span><span><i class="l-maybe"></i>Måske</span><span><i class="l-no"></i>Kan ikke</span><span><i class="l-none"></i>Mangler svar</span></p>`;
  }

  // ---------- Handlinger ----------

  function pick(id) {
    meId = id;
    store.set(id);
    resetDraft();
    renderMe();
    renderOverview();
    K.$('#me').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function join(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const name = form.elements.name.value.trim();
    const errorBox = K.$('.form-error', form);
    const fail = (message) => { errorBox.textContent = message; errorBox.hidden = false; };
    if (!name || name.includes('@')) {
      form.elements.name.focus();
      return fail('Skriv dit fornavn.');
    }
    const btn = K.$('button', form);
    btn.disabled = true;
    errorBox.hidden = true;
    const { data: id, error } = await sb.rpc('kandu_join', { p_poll_id: pollId, p_name: name });
    const loaded = !error && await load(true);
    btn.disabled = false;
    if (error) return fail(K.errMsg(error));
    if (!loaded || !poll.participants.some((p) => p.id === id)) return fail('Kunne ikke hente deltagerlisten. Prøv igen.');
    pick(id);
  }

  async function save() {
    const p = me();
    if (!p) return;
    const answers = {};
    poll.options.forEach((o) => { answers[o.id] = draft.answers[o.id] || 'no'; });
    const btn = K.$('[data-save]');
    btn.disabled = true;
    btn.textContent = 'Gemmer …';
    const { error } = await sb.rpc('kandu_answer', {
      p_poll_id: pollId, p_participant_id: p.id, p_answers: answers, p_comment: draft.comment,
    });
    if (error) {
      btn.disabled = false;
      btn.textContent = p.answered_at ? 'Gem ændringer' : 'Gem mit svar';
      if (/afsluttet/i.test(error.message || '')) { await refresh(true); }
      return K.toast(K.errMsg(error), 'error');
    }
    dirty = false;
    K.kickPush(); // reserve: databasen sender selv "alle har svaret" (kandu-push-setup.sql)
    K.toast(`Tak, ${p.name}. Dit svar er gemt`);
    await load(true);
    renderMe();
    renderOverview();
    K.$('#overview').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function refresh(force) {
    if (!(await load(true))) return;
    const finalNow = !!poll.final_option_id;
    if (force || finalNow !== wasFinal) {
      wasFinal = finalNow;
      renderShell();
      return;
    }
    renderHead();
    renderOverview();
    // Navnelisten opdateres kun, hvis man ikke er i gang med at svare
    if (!me()) {
      const active = document.activeElement;
      const joinForm = K.$('#join');
      const fillingName = joinForm && !joinForm.hidden && (K.$('[data-show-join]') || joinForm.elements.name.value);
      if (!fillingName && !(active && K.$('#me').contains(active))) renderMe();
    }
  }

  (async function start() {
    if (!(await load())) return;
    wasFinal = !!poll.final_option_id;
    renderShell();
    setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 20000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
  })();
})();
