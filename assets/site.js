// Filters the cards on the "All signings" page. The page works without this
// script (every signing is in the HTML); this only narrows what is shown.
(function () {
  var form = document.getElementById('filters');
  if (!form) return;
  var cards = Array.prototype.slice.call(document.querySelectorAll('#results .card:not(.card-ad)'));
  var count = document.getElementById('count');
  var empty = document.getElementById('empty');
  var keys = ['q', 'what', 'type', 'state', 'when', 'price'];
  var note = document.getElementById('filter-note');
  var zipBase = document.currentScript.getAttribute('data-zips');
  var fold = window.ahMatch.fold, near = window.ahMatch.near;
  // Search words per card, once, with accents and punctuation folded ("Acuña Jr." = "acuna jr").
  cards.forEach(function (c) { c.ahQ = fold(c.getAttribute('data-q')); });
  var vocab = {};
  cards.forEach(function (c) { c.ahQ.split(' ').forEach(function (w) { vocab[w] = 1; }); });
  vocab = Object.keys(vocab);
  // Category names in the "What" picker match data-cat; any other value is a sport (data-sport).
  var CATEGORIES = ['Sports', 'Entertainment', 'Musicians', 'Authors', 'Artists'];

  // Start from the address bar, so links like /events/?what=Football work.
  var params = new URLSearchParams(location.search);
  // Older links used ?sport=Football.
  if (!params.get('what') && params.get('sport')) params.set('what', params.get('sport'));
  keys.forEach(function (k) {
    var el = form.elements[k];
    var v = params.get(k);
    if (!el || !v) return;
    if (el.tagName === 'SELECT') {
      var ok = Array.prototype.some.call(el.options, function (o) { return o.value === v; });
      if (ok) el.value = v;
    } else {
      el.value = v;
    }
  });

  // No results. Logged out: always ask the fan to sign up for alerts (Sign Up with
  // what they searched filled in as a favorite). Logged in members already get
  // alerts, so they see the plain "add a signing we don't have" message.
  var alertBox = empty.querySelector('[data-empty="alerts"]');
  var filtersBox = empty.querySelector('[data-empty="filters"]');
  var signupHref = alertBox ? alertBox.querySelector('[data-empty-signup]').getAttribute('href') : '';

  // Same 72-hour rule as assets/app.js and account.js.
  function loggedIn() {
    try {
      var s = JSON.parse(localStorage.getItem('ah-session') || 'null');
      return !!(s && s.access_token && (!s.signed_in_at || Date.now() / 1000 - s.signed_in_at <= 72 * 3600));
    } catch (e) {
      return false;
    }
  }

  function searchName() {
    var v = form.elements.q.value.trim().replace(/\s+/g, ' ').slice(0, 60);
    // "julio rodriguez" reads better as "Julio Rodriguez"; leave other typing alone.
    if (v && v === v.toLowerCase()) v = v.replace(/(^|[\s\-'.])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); });
    return v;
  }

  function showEmpty(searchHits, pickers) {
    var member = !alertBox || loggedIn();
    if (alertBox) alertBox.hidden = member;
    filtersBox.hidden = !member;
    if (member) return;
    var name = searchName();
    var title = alertBox.querySelector('[data-empty-title]');
    var text = alertBox.querySelector('[data-empty-text]');
    if (!name) {
      title.textContent = 'No signings match those filters.';
      text.textContent = "Try clearing one, or sign up for alerts and we'll email you as soon as a signing for your favorite players and teams pops up.";
    } else if (searchHits > 0 && pickers) {
      // There are signings for this search, just not with these pickers.
      title.textContent = 'No ' + name + ' signings match those filters.';
      text.textContent = "Try clearing one, or sign up for alerts and we'll email you the next time a " + name + ' signing pops up.';
    } else {
      title.textContent = 'No active ' + name + ' signings or meetups right now.';
      text.textContent = "Sign up for alerts and we'll email you as soon as one pops up.";
    }
    alertBox.querySelector('[data-empty-signup]').setAttribute('href', name ? signupHref + '?fav=' + encodeURIComponent(name) : signupHref);
  }

  // Logging in or out in another tab changes which message fits.
  window.addEventListener('storage', function (e) {
    if (!e.key || e.key === 'ah-session') apply();
  });

  // ---- ZIP code distance. The ZIP is looked up in a file on this site, in the browser; it is never
  // sent anywhere or put in the address bar.
  var zips = {}, here = null, zipState = '';
  function readZip() {
    var z = form.elements.zip.value.trim();
    here = null; zipState = '';
    if (!z) return;
    if (!/^\d{5}$/.test(z)) { zipState = 'short'; return; }
    var file = zips[z[0]];
    if (file) {
      here = file.data ? (file.data[z.slice(1, 3)] || {})[z.slice(3)] || null : null;
      zipState = here ? 'ok' : file.data ? 'unknown' : file.failed ? 'failed' : 'loading';
      return;
    }
    zipState = 'loading';
    file = zips[z[0]] = {};
    fetch(zipBase + z[0] + '.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) { file.data = d; }).catch(function () { file.failed = true; }).then(apply);
  }
  function miles(a, b) {
    var r = Math.PI / 180, x = Math.sin((b[0] - a[0]) * r / 2), y = Math.sin((b[1] - a[1]) * r / 2);
    return 7918 * Math.asin(Math.sqrt(x * x + Math.cos(a[0] * r) * Math.cos(b[0] * r) * y * y));
  }
  // ---- Dates: [first, last] day wanted, as YYYY-MM-DD in the visitor's own time zone.
  function day(add) {
    var d = new Date(); d.setDate(d.getDate() + add);
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function span(v) {
    if (!v) return null;
    if (v !== 'weekend') return [day(0), day(Number(v))];
    var w = new Date().getDay(); // Friday to Sunday; already the weekend = what's left of it
    return [day(w === 0 || w >= 5 ? 0 : 5 - w), day(w === 0 ? 0 : 7 - w)];
  }

  // For assets/ask.js: how many signings match the search words, and who signs at them.
  var hitCards = [];
  window.ahSearch = {
    hits: function () { return hitCards.length; },
    // For assets/related.js: signings that fit the pickers but not the search words.
    others: function () { return cards.filter(function (c) { return c.ahFits && !c.ahHit; }); },
    names: function () {
      return hitCards.map(function (c) { var h = c.querySelector('h3'); return h ? h.textContent.trim() : ''; }).filter(function (n) { return n && !/ & |, /.test(n); });
    }
  };

  function apply() {
    var q = fold(form.elements.q.value).split(' ').filter(Boolean);
    // Nothing for the exact spelling: accept close spellings ("vasilevsky" finds Vasilevskiy).
    var close = null;
    function finds(c, w) { return c.ahQ.indexOf(w) !== -1; }
    if (q.length && !cards.some(function (c) { return q.every(function (w) { return finds(c, w); }); })) {
      close = {};
      q.forEach(function (w) { close[w] = vocab.filter(function (x) { return near(w, x); }); });
    }
    function matches(c) {
      return q.every(function (w) {
        if (finds(c, w)) return true;
        return !!close && (' ' + c.ahQ + ' ').split(' ').some(function (x) { return x && close[w].indexOf(x) !== -1; });
      });
    }
    readZip();
    var within = Number(form.elements.miles.value) || 100;
    var dates = span(form.elements.when.value);
    var top = Number(form.elements.price.value) || 0;
    var unpriced = 0;
    var type = form.elements.type.value;
    var what = form.elements.what.value;
    var byCat = CATEGORIES.indexOf(what) !== -1;
    var state = form.elements.state.value;
    var shown = 0;
    hitCards = [];
    var searchHits = 0; // cards that match the search words alone, ignoring the pickers
    // data-type is a space-separated list: a signing can be in person and mail-in.
    function hasType(c, t) { return (c.getAttribute('data-type') || '').split(' ').indexOf(t) !== -1; }
    cards.forEach(function (c) {
      var hit = matches(c);
      if (hit) { searchHits++; hitCards.push(c); }
      var ok = (!type || hasType(c, type)) &&
        (!what || (byCat ? c.getAttribute('data-cat') === what : (c.getAttribute('data-sport') || '').toLowerCase() === what.toLowerCase())) &&
        // "Mail-in" in the state picker: mail-ins have no state, they ship anywhere.
        (!state || (state === 'mail-in' ? hasType(c, 'mail-in') : c.getAttribute('data-state') === state));
      if (ok && dates) ok = c.getAttribute('data-date') <= dates[1] && c.getAttribute('data-end') >= dates[0];
      if (ok && here) {
        var ll = c.getAttribute('data-ll');
        ok = !!ll && miles(here, ll.split(',').map(Number)) <= within;
      }
      if (ok && top) {
        var p = c.getAttribute('data-price');
        if (p === '' && hit) unpriced++;
        ok = p !== '' && Number(p) <= top;
      }
      c.ahHit = hit; c.ahFits = ok;
      ok = ok && hit;
      c.hidden = !ok;
      if (ok) shown++;
    });
    count.textContent = shown + (shown === 1 ? ' signing' : ' signings');
    empty.hidden = shown !== 0;
    if (shown === 0) showEmpty(searchHits, type || what || state || dates || here || top);
    var notes = [];
    if (close && searchHits) notes.push('No exact match for "' + form.elements.q.value.trim() + '". Showing close spellings.');
    if (zipState === 'short') notes.push('Enter a 5-digit ZIP code to filter by distance.');
    if (zipState === 'unknown') notes.push("We don't recognize that ZIP code, so distance isn't applied.");
    if (zipState === 'failed') notes.push("Distance couldn't be loaded. Try again in a minute.");
    if (zipState === 'ok') notes.push('Distances are measured between ZIP code and city centers. Mail-in signings are left out.');
    if (unpriced) notes.push(unpriced + (unpriced === 1 ? ' more signing fits' : ' more signings fit') + ' but the organizer lists no price.');
    note.textContent = notes.join(' ');
    note.hidden = !notes.length;
    // The "Submit A Signing" card in the results steps aside when the no-results message (which has its own button) shows.
    var promo = document.querySelector('#results .promo');
    if (promo) promo.hidden = shown === 0;
    if (window.ahRelated) window.ahRelated();
    // Ads only between enough results: one needs 7 matching signings since the previous ad (or the top)
    // and at least one after it, so a short search never shows ads bunched together.
    var seen = 0, sinceAd = 0;
    Array.prototype.forEach.call(document.getElementById('results').children, function (el) {
      if (el.classList.contains('card-ad')) {
        var on = sinceAd >= 7 && shown - seen >= 1;
        el.hidden = !on;
        if (on) sinceAd = 0;
      } else if (el.classList.contains('card') && !el.classList.contains('promo') && !el.hidden) { seen++; sinceAd++; }
    });

    var next = new URLSearchParams();
    keys.forEach(function (k) {
      var v = form.elements[k].value.trim();
      if (v) next.set(k, v);
    });
    var qs = next.toString();
    try {
      history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
    } catch (e) {
      // Some embedded viewers refuse address changes; filtering still works.
    }
  }

  // Phones: the pickers sit behind a "More filters" button.
  var moreBtn = form.querySelector('[data-filters-more]');
  function openMore(on) { form.classList.toggle('is-open', on); moreBtn.setAttribute('aria-expanded', String(on)); moreBtn.textContent = on ? 'Fewer filters' : 'More filters'; }
  moreBtn.addEventListener('click', function () { openMore(!form.classList.contains('is-open')); });
  if (keys.some(function (k) { return k !== 'q' && form.elements[k].value; })) openMore(true);

  form.addEventListener('input', apply);
  form.addEventListener('submit', function (e) { e.preventDefault(); apply(); });
  form.addEventListener('reset', function () { setTimeout(apply, 0); });
  apply();
})();
