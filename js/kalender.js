/* Kandu – kalenderside (kalender.html?id=<afstemning>).
   Linket i mailen, der sendes når datoen er valgt. */
(function () {
  'use strict';

  const app = K.$('#app');
  const esc = K.esc;

  if (!K.configured()) {
    app.innerHTML = '<div class="panel center-note"><h1>Kandu mangler opsætning</h1></div>';
    return;
  }

  const pollId = new URLSearchParams(location.search).get('id') || '';
  if (!/^[0-9a-f-]{36}$/i.test(pollId)) {
    app.innerHTML = '<div class="panel center-note"><h1>Linket virker ikke</h1><p>Tjek, at du har hele linket fra mailen, eller bed afsenderen om et nyt.</p></div>';
    return;
  }

  (async function start() {
    const sb = K.client(false);
    const { data: poll, error } = await sb.rpc('kandu_get_poll', { p_poll_id: pollId });
    if (error) {
      app.innerHTML = `<div class="panel center-note"><h1>Kunne ikke hente datoen</h1><p>${esc(K.errMsg(error))}</p></div>`;
      return;
    }
    if (!poll) {
      app.innerHTML = '<div class="panel center-note"><h1>Arrangementet findes ikke</h1><p>Det er måske blevet slettet.</p></div>';
      return;
    }
    document.title = poll.title + ' – Kandu';
    const fin = poll.options.find((o) => o.id === poll.final_option_id);
    if (!fin) {
      app.innerHTML = `<div class="panel center-note final-card" data-theme="${K.themeId(poll.theme)}"><h1>${esc(poll.title)}</h1>
        <p>Datoen er ikke valgt endnu.</p>
        <p style="margin-top:16px"><a class="btn btn-primary" href="${esc(K.answerLink(poll.id))}">Se afstemningen</a></p></div>`;
      return;
    }
    const card = K.html(`
      <section class="panel final-card" data-theme="${K.themeId(poll.theme)}">
        <p class="final-tag">${esc(poll.title)}</p>
        ${K.finalDateHtml(fin, true)}
        ${poll.location ? `<p class="where">${esc(poll.location)}</p>` : ''}
        ${poll.description ? `<p class="desc" style="margin-top:12px;white-space:pre-line">${esc(poll.description)}</p>` : ''}
        <h2 style="margin-top:24px">Tilføj til din kalender</h2>
      </section>`);
    card.appendChild(K.calButtons(poll, fin));
    app.replaceChildren(card);
  })();
})();
