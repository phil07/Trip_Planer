// ─── STEUERERSTATTUNG BEIM EINKAUFEN (weltweit) ─────────────────────────────
// In vielen Ländern bekommen Reisende die Mehrwertsteuer auf mitgenommene Einkäufe bei der Ausreise zurück.
// Die App merkt sich solche Einkäufe (Feld taxFree am Budget-Eintrag), schätzt die Erstattung und erinnert
// zur Ausreise. Fehlt ein Land in RULES, gibt es dort keine Erstattung für Touristen (z. B. Großbritannien,
// USA) oder die Regeln ließen sich nicht verlässlich bestätigen – dann zeigt die App nichts an.
(function () {
  'use strict';
  const CAT = 'Shopping';
  // Regel: [Steuersatz %, Mindestbetrag, Währung, Bezug, Frist]
  //   Mindestbetrag: 0 = keiner, null = nicht bestätigt (Hinweis „im Laden erfragen“); 'netto' = ohne Steuer
  //   Bezug: r = je Beleg, d = je Laden und Tag, t = über die ganze Reise
  //   Frist bis zur Ausreise: Zahl = Tage, 'm3' = Monate, 'eu' = Ende des 3. Monats nach dem Kauf, '' = offen
  // Stand 12/2026. Quellen: Steuer- und Zollbehörden der Länder (Übersicht mit Belegen: priceglot.com/tax-free);
  // übrige EU-Länder nur mit Betrag, wenn zwei Übersichten übereinstimmen.
  const RULES = {
    jp: [10, 5000, 'JPY', 'd', 90, 'netto'],
    kr: [10, 15000, 'KRW', 'r', 'm3'],
    tw: [5, 2000, 'TWD', 'd', 90],
    th: [7, 2000, 'THB', 'd', 60],
    sg: [9, 100, 'SGD', 'd', 'm2'],
    cn: [12.36, 200, 'CNY', 'd', 90], // erstattet werden 11 % des Preises (11/89 = 12,36 %)
    id: [11, 5050000, 'IDR', 't', ''], // amtlich: ab 500.000 Rp Steuer
    au: [10, 300, 'AUD', 't', 60],
    za: [15, 250, 'ZAR', 't', 90],
    ae: [5, 250, 'AED', 'd', 90, 'netto'],
    mx: [16, 1200, 'MXN', 'r', ''],
    ma: [20, 2000, 'MAD', 'd', 'm3'],
    tr: [20, 1000, 'TRY', 'r', 'm3', 'netto'],
    ch: [8.1, 300, 'CHF', 'r', 90],
    no: [25, 315, 'NOK', 'r', ''],
    is: [24, null, 'ISK', 'r', ''],
    at: [20, 75.01, 'EUR', 'r', 'eu'],
    be: [21, 125.01, 'EUR', 'r', 'eu'],
    bg: [20, null, 'EUR', 'r', 'eu'],
    cy: [19, null, 'EUR', 'r', 'eu'],
    cz: [21, 2001, 'CZK', 'r', 'eu'],
    de: [19, 50.01, 'EUR', 'r', 'eu'],
    dk: [25, 300, 'DKK', 'r', 'eu'],
    ee: [24, 38.01, 'EUR', 'r', 'eu'],
    es: [21, 0, 'EUR', 'r', 'eu'],
    fi: [25.5, 40, 'EUR', 'r', 'eu'],
    fr: [20, 100.01, 'EUR', 'r', 'eu'],
    gr: [24, 50.01, 'EUR', 'r', 'eu'],
    hr: [25, 100.01, 'EUR', 'r', 'eu'],
    hu: [27, null, 'HUF', 'r', 'eu'],
    ie: [23, 75, 'EUR', 'r', 'eu'],
    it: [22, 70.01, 'EUR', 'r', 'eu'],
    lt: [21, null, 'EUR', 'r', 'eu'],
    lu: [17, 74, 'EUR', 'r', 'eu'],
    lv: [21, 44, 'EUR', 'r', 'eu'],
    mt: [18, null, 'EUR', 'r', 'eu'],
    nl: [21, 50, 'EUR', 'r', 'eu'],
    pl: [23, 200, 'PLN', 'r', 'eu'],
    pt: [23, 50.01, 'EUR', 'r', 'eu', 'netto'],
    ro: [21, null, 'RON', 'r', 'eu'],
    se: [25, 200, 'SEK', 'r', 'eu'],
    si: [22, 50.01, 'EUR', 'r', 'eu'],
    sk: [23, 100.01, 'EUR', 'r', 'eu'],
  };
  const SINCE = { jp: '2026-11-01' }; // Japan: vorher direkt im Laden steuerfrei
  // Wer in der EU wohnt, bekommt in EU-Ländern nichts zurück. Schalter in den Einstellungen, Standard: Wohnsitz EU.
  const HOME_KEY = 'tp_home_noneu';
  const homeNonEu = () => {
    try {
      return localStorage.getItem(HOME_KEY) === '1';
    } catch (e) {
      softErr(e);
      return false;
    }
  };
  const code = () =>
    typeof tripCountry === 'string' && tripCountry.trim()
      ? langForCountry(tripCountry).cc || ''
      : '';
  function rule() {
    const cc = code();
    const r = RULES[cc];
    if (!r || (r[4] === 'eu' && !homeNonEu())) return null;
    return { cc, rate: r[0], min: r[1], cur: r[2], per: r[3], term: r[4], net: r[5] === 'netto' };
  }
  const possible = (e) => {
    const r = rule();
    return !!r && e.cat === CAT && (!e.date || e.date >= (SINCE[r.cc] || ''));
  };
  const departure = () => computedData[places.length - 1]?.isoEnd || '';
  const iso = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  // Letzter Tag, an dem die Ware ausgeführt werden kann ('' = Frist nicht bekannt)
  function lastDay(date, term) {
    const d = parseISODate(date);
    if (term === 'eu') return iso(new Date(d.getFullYear(), d.getMonth() + 4, 0));
    if (typeof term === 'number')
      return iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + term));
    const m = /^m(\d)$/.exec(term);
    if (!m) return '';
    const end = new Date(d.getFullYear(), d.getMonth() + Number(m[1]) + 1, 0);
    return iso(new Date(end.getFullYear(), end.getMonth(), Math.min(d.getDate(), end.getDate())));
  }
  const paid = (e) =>
    (e.cur || 'EUR') === 'EUR'
      ? { cur: 'EUR', n: Number(e.amount) }
      : { cur: e.cur, n: Number(e.origAmount) };

  // Höchstens so viel kommt zurück: die Steuer im Bruttopreis (Satz/(100+Satz)); ermäßigte Waren und Gebühren
  // der Dienstleister senken den Betrag.
  function summary(entries, dep) {
    const r = rule();
    const list = r ? entries.filter((e) => e.taxFree && possible(e)) : [];
    const late = list.filter((e) => {
      const last = dep && e.date ? lastDay(e.date, r.term) : '';
      return last && dep > last;
    });
    const ok = list.filter((e) => !late.includes(e));
    const sum = ok.reduce((s, e) => s + Number(e.amount || 0), 0);
    const inCur = ok.map(paid).filter((p) => p.cur === r?.cur && p.n > 0);
    const total = inCur.reduce((s, p) => s + p.n, 0);
    const small = !r?.min
      ? 0
      : r.per === 't'
        ? inCur.length === ok.length && total && total < r.min
          ? ok.length
          : 0
        : inCur.filter((p) => p.n < r.min).length;
    return {
      n: list.length,
      late: late.length,
      small,
      sum,
      refund: r ? Math.round((sum * r.rate * 100) / (100 + r.rate)) / 100 : 0,
    };
  }
  const money = (n, cur) =>
    new Intl.NumberFormat(uiLocale(), {
      style: 'currency',
      currency: cur,
      minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(n);
  function minText(r) {
    if (r.min === null) return _t('taxfree.minOffen');
    if (!r.min) return _t('taxfree.minKein');
    return _t('taxfree.min_' + r.per, {
      min: money(r.min, r.cur) + (r.net ? ' ' + _t('taxfree.ohneSteuer') : ''),
    });
  }

  const icon = (n, fb) => `<i class="ph ph-${n}" data-fb="${fb}" aria-hidden="true"></i>`;
  function cardHtml() {
    const r = rule();
    if (!r) return '';
    const dep = departure();
    const s = summary(budget.entries, dep);
    if (!s.n) return '';
    const notes = [
      s.small
        ? _t('taxfree.klein_' + r.per, {
            n: s.small,
            min: money(r.min, r.cur) + (r.net ? ' ' + _t('taxfree.ohneSteuer') : ''),
          })
        : '',
      s.late ? _t('taxfree.zuSpaet', { n: s.late }) : '',
    ].filter(Boolean);
    return `<div class="budget-card tf-card" id="taxfreeCard">
      <div class="home-card-title">${_t('taxfree.titel')}</div>
      <div class="tf-sum">${_t('taxfree.bisZu', { amount: `<b>${fmtEuro(s.refund)}</b>` })}</div>
      <div class="budget-sub">${_t(s.n === 1 ? 'taxfree.einKauf' : 'taxfree.kaeufe', { n: s.n })}${dep ? ' · ' + _t('taxfree.ausreise', { date: fmtDate(dep) }) : ''}</div>
      ${notes.map((n) => `<div class="budget-sub">${icon('warning-circle', '⚠️')} ${n}</div>`).join('')}
      <div class="budget-sub">${_t(r.cc === 'jp' ? 'taxfree.ablauf' : 'taxfree.ablaufWelt')}</div>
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
    else
      document.getElementById('b-taxfree-hint').textContent =
        `${minText(rule())} ${_t('taxfree.zeigen')}`;
  }
  function resetModal(on = false) {
    const box = document.getElementById('b-taxfree');
    if (box) box.checked = on;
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
    if (e.target?.id === 'home-noneu') {
      try {
        localStorage.setItem(HOME_KEY, e.target.checked ? '1' : '0');
      } catch (err) {
        softErr(err);
      }
      renderBudget();
      window.reminders?.render();
    }
  });

  // Für features/reminders.js: Ausreisetag und Anzahl, sonst null
  function reminder() {
    const r = rule();
    if (!r) return null;
    const day = departure(),
      s = summary(budget.entries, day);
    return day && s.n > s.late ? { day, n: s.n - s.late, japan: r.cc === 'jp' } : null;
  }

  window.taxfree = { cardHtml, entryHtml, syncModal, resetModal, readModal, reminder };
  const box = document.getElementById('home-noneu');
  if (box) box.checked = homeNonEu();
  // Das Budget wurde evtl. vor diesem Skript gezeichnet
  if (typeof renderBudget === 'function') renderBudget();
})();
