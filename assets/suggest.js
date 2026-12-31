// Typo-tolerant name matching (window.ahMatch, also used by the search in site.js) and the short
// suggestion list under the favorites boxes (inputs with data-suggest: "add" adds the pick to the
// favorites list, "fill" just fills the box). Shows at most 6 names, and only after 2 letters.
(function () {
  function fold(v) {
    return String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’.`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }
  // Edit distance (swapped neighbours count as one), given up once it passes max.
  function distance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var before = [], prev = [], cur = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      var low = i;
      for (j = 1; j <= b.length; j++) {
        var cost = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], before[j - 2] + 1);
        if (cur[j] < low) low = cur[j];
      }
      if (low > max) return max + 1;
      before = prev; prev = cur;
    }
    return prev[b.length];
  }
  // How many typos to forgive: none in short words, one from 5 letters, two from 8.
  function allowed(w) { return w.length >= 8 ? 2 : w.length >= 5 ? 1 : 0; }
  function near(typed, word) {
    var max = allowed(typed);
    return max > 0 && typed[0] === word[0] && distance(typed, word, max) <= max;
  }
  window.ahMatch = { fold: fold, near: near, find: find, load: load };

  var self = document.currentScript;
  var url = self && self.getAttribute('data-names');
  var names = null, lists = null, loading = null;
  function load() {
    if (!loading) {
      loading = fetch(url).then(function (r) { return r.ok ? r.json() : { names: [], popular: [] }; })
        .then(function (l) { var top = {}; lists = { names: l.names, teams: l.teams || [], current: l.current || [] };
          l.popular.forEach(function (n) { top[fold(n)] = 1; });
          names = l.names.map(function (n) { var f = fold(n); return { name: n, f: f, words: f.split(' '), known: top[f] ? 0 : 1 }; });
         })
        .then(function () { return lists; }).catch(function () { loading = null; return null; });
    }
    return loading;
  }
  function find(text) {
    var q = fold(text), words = q.split(' ');
    if (q.length < 2 || !names) return [];
    var hits = [];
    names.forEach(function (n) {
      var rank = n.f.indexOf(q) === 0 ? 0 : 9;
      if (rank && words.every(function (w) { return n.words.some(function (x) { return x.indexOf(w) === 0; }); })) rank = 1;
      if (rank < 9) hits.push([rank, n.name, n.known]);
    });
    if (!hits.length) {
      names.forEach(function (n) {
        if (words.every(function (w) { return n.words.some(function (x) { return x.indexOf(w) === 0 || near(w, x) || (w.length >= 5 && near(w, x.slice(0, w.length))); }); })) hits.push([2, n.name, n.known]);
      });
    }
    return hits.sort(function (a, b) { return a[2] - b[2] || a[0] - b[0] || a[1].length - b[1].length || a[1].localeCompare(b[1]); }).slice(0, 6).map(function (h) { return h[1]; });
  }

  Array.prototype.forEach.call(document.querySelectorAll('input[data-suggest]'), function (input, k) {
    var wrap = document.createElement('div');
    wrap.className = 'suggest';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    var box = document.createElement('ul');
    box.className = 'suggest-list'; box.id = 'suggest-' + k; box.hidden = true;
    box.setAttribute('role', 'listbox'); box.setAttribute('aria-label', 'Suggestions');
    wrap.appendChild(box);
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', box.id);
    input.setAttribute('aria-expanded', 'false');
    var at = -1;
    function close() { box.hidden = true; at = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }
    function mark(i) {
      at = i;
      Array.prototype.forEach.call(box.children, function (li, j) { li.setAttribute('aria-selected', String(j === i)); });
      if (i >= 0) input.setAttribute('aria-activedescendant', box.children[i].id); else input.removeAttribute('aria-activedescendant');
    }
    function pick(name) {
      input.value = name;
      close();
      if (input.getAttribute('data-suggest') === 'add') input.dispatchEvent(new CustomEvent('ah-pick'));
      input.focus();
    }
    function draw() {
      var list = document.activeElement === input ? find(input.value) : [];
      box.textContent = '';
      list.forEach(function (n, i) {
        var li = document.createElement('li');
        li.id = box.id + '-' + i; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', 'false');
        li.textContent = n;
        // mousedown, not click: the box would lose focus and close first.
        li.addEventListener('mousedown', function (e) { e.preventDefault(); pick(n); });
        box.appendChild(li);
      });
      at = -1;
      box.hidden = !list.length;
      input.setAttribute('aria-expanded', String(!!list.length));
      input.removeAttribute('aria-activedescendant');
    }
    input.addEventListener('focus', load);
    input.addEventListener('input', function () { if (names) draw(); else { var l = load(); if (l) l.then(function () { if (names) draw(); }); } });
    input.addEventListener('blur', close);
    // Capture, so choosing with Enter comes before the form's own Enter handling.
    wrap.addEventListener('keydown', function (e) {
      if (box.hidden) return;
      var n = box.children.length;
      if (e.key === 'ArrowDown') { e.preventDefault(); mark((at + 1) % n); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); mark((at + n - 1 + (at < 0 ? 1 : 0)) % n); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Enter' && at >= 0) { e.preventDefault(); e.stopPropagation(); pick(box.children[at].textContent); }
      else if (e.key === 'Enter') close();
    }, true);
  });
})();
