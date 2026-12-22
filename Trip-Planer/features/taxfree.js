// ─── STEUERFREI EINKAUFEN (nur Japan) ───────────────────────────────────────
// Seit 1. November 2026 zahlt man im Laden den vollen Preis und bekommt die Mehrwertsteuer erst bei der
// Ausreise zurück (Zollterminal bzw. Visit Japan Web, vor dem Check-in). Die App merkt sich dafür Einkäufe
// mit Steuererstattung (Feld taxFree am Budget-Eintrag), schätzt die Erstattung und erinnert zur Ausreise.
// Regeln: ab 5.000 ¥ ohne Steuer je Laden und Tag, Ausreise innerhalb von 90 Tagen.
(function () {
  'use strict';
  const SINCE = '2026-11-01';
  const MIN_GROSS = 5400; // 5.000 ¥ plus 8 % (Lebensmittel) – darunter reicht ein Kauf allein sicher nicht
  const DAYS = 90;
  const CAT = 'Shopping';
  const active = () => typeof tripCountry === 'string' && tripCountry.trim() === 'Japan';
  const possible = (e) => active() && e.cat === CAT && (!e.date || e.date >= SINCE);
  const departure = () => computedData[places.length - 1]?.isoEnd || '';
  const daysBetween = (a, b) => Math.round((parseISODate(b) - parseISODate(a)) / 864e5);

  // Höchstens so viel kommt zurück: 10 % Steuer im Bruttopreis = 10/110 (Lebensmittel nur 8 %)
  function summary(entries, dep) {
    const list = entries.filter((e) => e.taxFree && possible(e));
    const late = list.filter((e) => dep && e.date && daysBetween(e.date, dep) > DAYS);
    const ok = list.filter((e) => !late.includes(e));
    const sum = ok.reduce((s, e) => s + Number(e.amount || 0), 0);
    return {
      n: list.length,
      late: late.length,
      small: ok.filter((e) => e.cur === 'JPY' && e.origAmount < MIN_GROSS).length,
      sum,
      refund: Math.round((sum * 1000) / 110) / 100,
    };
  }

  const icon = (n, fb) => `<i class="ph ph-${n}" data-fb="${fb}" aria-hidden="true"></i>`;
  function cardHtml() {
    if (!active()) return '';
    const dep = departure();
    const s = summary(budget.entries, dep);
    if (!s.n) return '';
    const notes = [
      s.small ? _t('taxfree.klein', { n: s.small }) : '',
      s.late ? _t('taxfree.zuSpaet', { n: s.late }) : '',
    ].filter(Boolean);
    return `<div class="budget-card tf-card" id="taxfreeCard">
      <div class="home-card-title">${_t('taxfree.titel')}</div>
      <div class="tf-sum">${_t('taxfree.bisZu', { amount: `<b>${fmtEuro(s.refund)}</b>` })}</div>
      <div class="budget-sub">${_t(s.n === 1 ? 'taxfree.einKauf' : 'taxfree.kaeufe', { n: s.n })}${dep ? ' · ' + _t('taxfree.ausreise', { date: fmtDate(dep) }) : ''}</div>
      ${notes.map((n) => `<div class="budget-sub">${icon('warning-circle', '⚠️')} ${n}</div>`).join('')}
      <div class="budget-sub">${_t('taxfree.ablauf')}</div>
    </div>`;
  }
  // Knopf an einer vorhandenen Shopping-Ausgabe: an- und abwählen
  function entryHtml(e) {
    if (!possible(e)) return '';
    return `<button type="button" class="tf-toggle" data-taxfree="${esc(e.id)}" aria-pressed="${!!e.taxFree}">${icon(e.taxFree ? 'check-square' : 'square', e.taxFree ? '☑' : '☐')} ${_t('taxfree.knopf')}</button>`;
  }
  function toggle(id) {
    const e = budget.entries.find((x) => x.id === id);
    if (!e) return;
    if (e.taxFree) delete e.taxFree;
    else e.taxFree = true;
    haptic();
    saveBudget();
    renderBudget();
    window.reminders?.render();
    document.querySelector(`[data-taxfree="${CSS.escape(id)}"]`)?.focus();
  }

  // ── Dialog „Ausgabe hinzufügen“ ──
  function syncModal() {
    const row = document.getElementById('b-taxfree-row');
    if (!row) return;
    const show = possible({
      cat: catOf(document.getElementById('b-cat').value),
      date: document.getElementById('b-date').value,
    });
    row.hidden = !show;
    if (!show) document.getElementById('b-taxfree').checked = false;
  }
  function resetModal() {
    const box = document.getElementById('b-taxfree');
    if (box) box.checked = false;
    syncModal();
  }
  const readModal = () =>
    !document.getElementById('b-taxfree-row')?.hidden &&
    document.getElementById('b-taxfree')?.checked
      ? { taxFree: true }
      : {};

  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-taxfree]');
    if (b) toggle(b.dataset.taxfree);
  });
  document.addEventListener('change', (e) => {
    if (e.target?.id === 'b-date') syncModal();
  });

  // Für features/reminders.js: Ausreisetag und Anzahl, sonst null
  function reminder() {
    if (!active()) return null;
    const day = departure(),
      s = summary(budget.entries, day);
    return day && s.n > s.late ? { day, n: s.n - s.late } : null;
  }

  window.taxfree = { cardHtml, entryHtml, syncModal, resetModal, readModal, reminder };
  // Das Budget wurde evtl. vor diesem Skript gezeichnet
  if (typeof renderBudget === 'function') renderBudget();
})();
