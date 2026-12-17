// ─── Ereignis-Attribute ohne Inline-JavaScript ───────────────────────────────
// Statt onclick="…" stehen Aufrufe in data-click, data-input, data-change, data-enter (Enter-Taste),
// data-enter-space (Enter/Leertaste, für role="button") und data-error. Sie werden hier gelesen und
// ohne eval ausgeführt – so kommt die App mit einer strengen Content-Security-Policy aus, und Text aus
// fremden Quellen kann in diesen Attributen nie als Code laufen.
//
// Erlaubt ist nur: Aufrufe globaler Funktionen bzw. Methoden (fn(…), obj.fn(…)), mehrere mit „;“ getrennt.
// Argumente: 'Text', Zahlen, true/false/null, this, event, this.a.b, this.files[0], +this.dataset.id.
// Jedes Element bekommt einen eigenen Listener (wie bei onclick), damit Reihenfolge und Bubbling gleich bleiben.
(function () {
  'use strict';
  const EVENTS = {
    click: 'click',
    input: 'input',
    change: 'change',
    enter: 'keydown',
    'enter-space': 'keydown',
    error: 'error',
  };
  const parsed = new Map();

  // ── Parser ──
  function parse(src) {
    if (parsed.has(src)) return parsed.get(src);
    let i = 0;
    const s = src;
    const ws = () => {
      while (i < s.length && /\s/.test(s[i])) i++;
    };
    const err = (m) => {
      throw new Error(`data-Handler „${src}“: ${m} bei Zeichen ${i}`);
    };
    const ident = () => {
      ws();
      const m = /^[A-Za-z_$][\w$]*/.exec(s.slice(i));
      if (!m) err('Name erwartet');
      i += m[0].length;
      return m[0];
    };
    function path() {
      const p = [ident()];
      for (;;) {
        ws();
        if (s[i] === '.') {
          i++;
          p.push(ident());
        } else if (s[i] === '[') {
          i++;
          ws();
          const m = /^\d+/.exec(s.slice(i));
          if (!m) err('Index erwartet');
          i += m[0].length;
          ws();
          if (s[i] !== ']') err('] erwartet');
          i++;
          p.push(Number(m[0]));
        } else return p;
      }
    }
    function arg() {
      ws();
      if (s[i] === '+') {
        i++;
        return { num: arg() };
      }
      if (s[i] === '-' && /\d/.test(s[i + 1] || '')) {
        i++;
        const a = arg();
        return { lit: -a.lit };
      }
      if (s[i] === "'" || s[i] === '"') {
        const q = s[i++];
        let out = '';
        while (i < s.length && s[i] !== q) {
          if (s[i] === '\\') i++;
          out += s[i++];
        }
        if (s[i] !== q) err('Text nicht beendet');
        i++;
        return { lit: out };
      }
      const n = /^\d+(\.\d+)?/.exec(s.slice(i));
      if (n) {
        i += n[0].length;
        return { lit: Number(n[0]) };
      }
      const p = path();
      ws();
      if (s[i] === '(') {
        const c = call(p);
        return { call: c };
      }
      if (p.length === 1 && (p[0] === 'true' || p[0] === 'false')) return { lit: p[0] === 'true' };
      if (p.length === 1 && p[0] === 'null') return { lit: null };
      if (p[0] !== 'this' && p[0] !== 'event') err('nur this/event als Variable');
      return { ref: p };
    }
    function call(fn) {
      ws();
      if (s[i] !== '(') err('( erwartet');
      i++;
      const args = [];
      ws();
      if (s[i] !== ')')
        for (;;) {
          args.push(arg());
          ws();
          if (s[i] === ',') {
            i++;
            continue;
          }
          break;
        }
      ws();
      if (s[i] !== ')') err(') erwartet');
      i++;
      return { fn, args };
    }
    const calls = [];
    for (;;) {
      ws();
      if (i >= s.length) break;
      calls.push(call(path()));
      ws();
      if (s[i] === ';') {
        i++;
        continue;
      }
      ws();
      if (i < s.length) err('; erwartet');
    }
    parsed.set(src, calls);
    return calls;
  }

  // ── Ausführen ──
  function value(a, el, ev) {
    if ('lit' in a) return a.lit;
    if ('num' in a) return +value(a.num, el, ev);
    if ('call' in a) return invoke(a.call, el, ev);
    let v = a.ref[0] === 'this' ? el : ev;
    for (const k of a.ref.slice(1)) {
      if (v == null) return undefined;
      v = v[k];
    }
    return v;
  }
  function invoke(c, el, ev) {
    let obj = window,
      fn = window[c.fn[0]];
    for (const k of c.fn.slice(1)) {
      obj = fn;
      fn = fn == null ? undefined : fn[k];
    }
    // Fehlt die Funktion (Modul noch nicht geladen), passiert nichts – wie vorher „window.x && x()“
    if (typeof fn !== 'function' && window.lazyFeatures && !window.lazyFeatures.done) {
      window.lazyFeatures.load().then(() => invoke(c, el, ev));
      return undefined;
    }
    if (typeof fn !== 'function') {
      console.warn('data-Handler: ' + c.fn.join('.') + ' fehlt');
      return undefined;
    }
    return fn.apply(
      obj === window ? undefined : obj,
      c.args.map((a) => value(a, el, ev)),
    );
  }
  function run(src, el, ev) {
    let calls;
    try {
      calls = parse(src);
    } catch (e) {
      console.error(e.message);
      return;
    }
    for (const c of calls) invoke(c, el, ev);
  }
  window.runDataHandler = run;

  // ── Binden: ein Listener pro Element und Ereignis ──
  const bound = new WeakMap();
  const SEL = Object.keys(EVENTS)
    .map((k) => `[data-${k}]`)
    .join(',');
  function bindEl(el) {
    let done = bound.get(el);
    if (!done) {
      done = new Set();
      bound.set(el, done);
    }
    for (const k of Object.keys(EVENTS)) {
      if (done.has(k) || !el.hasAttribute('data-' + k)) continue;
      done.add(k);
      el.addEventListener(EVENTS[k], function (ev) {
        const src = el.getAttribute('data-' + k);
        if (!src) return;
        if (k === 'enter' && ev.key !== 'Enter') return;
        if (k === 'enter-space' && ev.key !== 'Enter' && ev.key !== ' ') return;
        if (k === 'enter' || k === 'enter-space') ev.preventDefault();
        run(src, el, ev);
      });
    }
  }
  function bindAll(root) {
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1 && root.matches(SEL)) bindEl(root);
    root.querySelectorAll?.(SEL).forEach(bindEl);
  }
  window.bindDataHandlers = bindAll;
  bindAll(document);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'attributes') {
        bindEl(m.target);
        continue;
      }
      m.addedNodes.forEach(bindAll);
    }
  }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: Object.keys(EVENTS).map((k) => 'data-' + k),
  });

  // Kleine Helfer für Fälle, die vorher Inline-Ausdrücke waren
  window.closeDialog = (el) => el?.closest('dialog')?.close();
  window.showDialog = (id) => document.getElementById(id)?.showModal();
  window.clickId = (id) => document.getElementById(id)?.click();
  window.removeEl = (el) => el?.remove();
  window.textOf = (id) => document.getElementById(id)?.textContent || '';
})();
