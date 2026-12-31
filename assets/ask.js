// "Want alerts for <signer>?" card on /events/ (askBox() in build.mjs). Shown above the results after
// someone searches for a signer or team by name, to visitors who aren't members. They can add more
// names (LIMIT, counting the one searched), then "Get Alerts" opens /signup/ with the names in ?fav=
// and the email in sessionStorage ('ah-signup-email', as the fan pass does). "No thanks" hides it for
// 14 days (localStorage 'ah-ask-closed'). Never a pop-up: it sits in the page and the results stay visible.
(function () {
  var box = document.querySelector('[data-ask]');
  var search = document.getElementById('filters');
  if (!box || !search || !window.ahSearch || !window.ahMatch) return;
  var LIMIT = { people: 5, teams: 2 };
  var DAYS = 14;
  var fold = window.ahMatch.fold, near = window.ahMatch.near;
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  // Same rule as the join card and the phone bar: members never see it.
  function off() {
    if (get('ah-session') || get('ah-first-name') || get('ah-favorites') || get('ah-member')) return true;
    return Date.now() - Number(get('ah-ask-closed') || 0) < DAYS * 864e5;
  }
  var $ = function (s) { return box.querySelector(s); };
  var input = $('#ask-add'), email = $('#ask-email'), note = $('[data-ask-note]'), chips = $('[data-ask-chips]');
  var main = '', extra = [], lists = null, asked = '';

  function tidy(v) {
    v = String(v || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    if (v && v === v.toLowerCase()) v = v.replace(/(^|[\s\-'.])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); });
    return v;
  }
  // "seahawks" → "Seattle Seahawks", when only one team ends that way ("giants" stays as typed).
  function teamBy(f) {
    if (!lists || !f) return null;
    var hit = lists.teams.filter(function (t) { return fold(t) === f; })[0];
    if (hit) return hit;
    hit = lists.current.filter(function (t) { var x = fold(t); return x.slice(-f.length - 1) === ' ' + f; });
    return hit.length === 1 ? hit[0] : null;
  }
  function proper(v) {
    var f = fold(v), t = teamBy(f);
    if (t) return t;
    var n = lists && lists.names.filter(function (x) { return fold(x) === f; })[0];
    return n || tidy(v);
  }
  function isTeam(n) { return !!(lists && teamBy(fold(n))); }
  function counts() {
    var c = { people: 0, teams: 0 };
    [main].concat(extra).forEach(function (n) { if (n) c[isTeam(n) ? 'teams' : 'people']++; });
    return c;
  }

  // The signer or team a search is about, or '' (cities, shows, single first names…).
  // From the signing cards first, so the card is there before the full name list has loaded.
  function whoFromCards(q) {
    var f = fold(q), words = f.split(' '), seen = {}, only = [];
    var names = window.ahSearch.names();
    for (var i = 0; i < names.length; i++) {
      if (fold(names[i]) === f) return names[i];
      if (!seen[names[i]]) { seen[names[i]] = 1; only.push(names[i]); }
    }
    only = only.filter(function (n) {
      var w = fold(n).split(' ');
      return words.every(function (x) { return w.some(function (y) { return (x.length > 2 && y.indexOf(x) === 0) || near(x, y); }); });
    });
    return only.length === 1 && f.length > 3 ? only[0] : '';
  }
  function whoFromList(q) {
    var f = fold(q), t = teamBy(f);
    if (t) return t;
    var exact = lists.names.filter(function (n) { return fold(n) === f; })[0];
    if (exact) return exact;
    if (f.indexOf(' ') < 0 && f.length < 6) return '';
    var some = window.ahMatch.find(q);
    if (some.length === 1) return some[0];
    // "Ken Griffey" is both Sr. and Jr.: alerts match on the words, so keep it as typed.
    return f.indexOf(' ') > 0 && some.length && some.every(function (n) { return (fold(n) + ' ').indexOf(f + ' ') === 0; }) ? tidy(q) : '';
  }

  function hide() { box.hidden = true; document.documentElement.classList.remove('ask-on'); }
  function show(name) {
    main = name;
    extra = extra.filter(function (n) { return fold(n) !== fold(name); });
    var none = window.ahSearch.hits() === 0;
    $('[data-ask-before]').textContent = none ? 'No signings yet. Want to know when ' : 'Want alerts for ';
    $('[data-ask-name]').textContent = none ? name : name + '?';
    $('[data-ask-after]').textContent = none ? (isTeam(name) ? ' players sign?' : ' signs?') : '';
    box.classList.toggle('is-none', none);
    draw();
    box.hidden = false;
    document.documentElement.classList.add('ask-on');
  }
  function check() {
    var q = search.elements.q.value.trim();
    if (off() || fold(q).length < 3) { asked = ''; return hide(); }
    if (q === asked && !box.hidden) return;
    asked = q;
    var name = whoFromCards(q);
    if (name) show(name); else hide();
    window.ahMatch.load().then(function (l) {
      if (!l || asked !== q) return;
      lists = l;
      var n = whoFromList(q) || name;
      if (n) show(n);
    });
  }

  function draw() {
    chips.textContent = '';
    [main].concat(extra).forEach(function (n, i) {
      var li = document.createElement('li');
      li.appendChild(document.createTextNode(n));
      if (i) {
        var b = document.createElement('button');
        b.type = 'button'; b.textContent = '\u00d7'; b.setAttribute('aria-label', 'Remove ' + n);
        b.addEventListener('click', function () { extra.splice(i - 1, 1); say(''); draw(); input.focus(); });
        li.appendChild(b);
      }
      chips.appendChild(li);
    });
    var c = counts();
    $('[data-ask-count]').textContent = 'People ' + c.people + ' of ' + LIMIT.people + ' \u00b7 Teams ' + c.teams + ' of ' + LIMIT.teams;
  }
  function say(t) { note.textContent = t; }
  // True when there is nothing left waiting in the box.
  function add() {
    var n = proper(input.value);
    if (!n) return true;
    var kind = isTeam(n) ? 'teams' : 'people';
    if ([main].concat(extra).some(function (x) { return fold(x) === fold(n); })) { input.value = ''; say(n + ' is already on your list.'); return true; }
    if (counts()[kind] >= LIMIT[kind]) { say('You can add up to ' + LIMIT[kind] + ' ' + kind + '. Remove one to add ' + n + '.'); return false; }
    extra.push(n);
    input.value = '';
    say('');
    draw();
    return true;
  }

  input.addEventListener('ah-pick', add);
  input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  $('[data-ask-add]').addEventListener('click', function () { add(); input.focus(); });
  $('[data-ask-yes]').addEventListener('click', function () { box.classList.add('is-open'); input.focus(); });
  Array.prototype.forEach.call(box.querySelectorAll('[data-ask-no]'), function (b) {
    b.addEventListener('click', function () { set('ah-ask-closed', String(Date.now())); hide(); });
  });
  $('form').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!add()) return input.focus();
    var v = email.value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { say('Please enter a valid email address.'); return email.focus(); }
    try { sessionStorage.setItem('ah-signup-email', v); } catch (err) {}
    location.href = box.getAttribute('data-signup') + '?' + [main].concat(extra).map(function (n) { return 'fav=' + encodeURIComponent(n); }).join('&');
  });

  // Ask once a search is finished (Enter, or leaving the box), not on every letter.
  search.addEventListener('submit', check);
  search.elements.q.addEventListener('change', check);
  search.elements.q.addEventListener('input', function () { if (!box.hidden && search.elements.q.value.trim() !== asked) hide(); });
  search.addEventListener('reset', function () { asked = ''; hide(); });
  if (search.elements.q.value.trim()) check();
})();
