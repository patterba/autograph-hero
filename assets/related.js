// "Related signings" under a search on /events/: after a search for a signer, up to 4 other signings,
// whether or not that signer has any. Same team first (the one they spent longest with, signers best known
// for that team ahead of short stays), then the same sport, then the same category; one card per signer, soonest first. A name we know nothing about gets
// the next signings coming up. The pickers (state, date, price…) still apply. Cards are copies of the
// ones already in the page; /related.json (relatedIndex() in build.mjs) says who each signer is and is
// only fetched once someone searches.
(function () {
  var box = document.getElementById('related');
  var form = document.getElementById('filters');
  if (!box || !form || !window.ahSearch || !window.ahMatch) return;
  var SHOW = 4, MIN = 2;
  var fold = window.ahMatch.fold, near = window.ahMatch.near;
  var grid = box.querySelector('[data-related-cards]'), head = box.querySelector('h2'), more = box.querySelector('.more');
  var index = null, loading = null, timer = 0;

  function load() {
    if (!loading) {
      loading = fetch(box.getAttribute('data-src')).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
        index = { teams: d.teams, who: {}, names: [] };
        Object.keys(d.who).forEach(function (n) { var f = fold(n); if (!index.who[f]) { index.who[f] = d.who[n]; index.names.push(f); } });
      }).catch(function () { loading = null; });
    }
    return loading;
  }
  function person(w) { return { sport: w[0], cat: w[1], teams: w[2].map(function (i) { return index.teams[i]; }) }; }

  // Who the search is about. null = a city, a show or a team with signings of its own: nothing to add.
  function about(q, hits) {
    var f = fold(q), words = f.split(' ');
    if (index.who[f]) return person(index.who[f]);
    var team = index.teams.filter(function (t) { return fold(t[0]) === f; });
    if (!team.length) team = index.teams.filter(function (t) { return fold(t[0]).slice(-f.length - 1) === ' ' + f; });
    if (team.length) return hits || team.length > 1 ? null : { sport: team[0][2], cat: 'Sports', teams: [] };
    function fits(n) { var w = n.split(' '); return words.every(function (x) { return w.some(function (y) { return (x.length > 2 && y.indexOf(x) === 0) || near(x, y); }); }); }
    if (hits) {
      // Every result is the same signer ("skenes").
      var seen = {};
      window.ahSearch.names().forEach(function (n) { seen[fold(n)] = 1; });
      var only = Object.keys(seen);
      return only.length === 1 && fits(only[0]) && index.who[only[0]] ? person(index.who[only[0]]) : null;
    }
    var some = index.names.filter(function (n) { return (n + ' ').indexOf(f + ' ') === 0; });
    var start = some.length > 0; // "ken griffey" starts both Jr. and Sr.: the bigger name
    if (!start) some = index.names.filter(fits);
    if (start) some.sort(function (a, b) { return (index.who[b][3] || 0) - (index.who[a][3] || 0); });
    return start || some.length === 1 ? person(index.who[some[0]]) : { sport: '', cat: '', teams: [] };
  }

  function pick(who) {
    var scored = [], seen = {};
    function label(c) { return c.querySelector('.card-body .eyebrow').textContent; }
    window.ahSearch.others().forEach(function (c, i) {
      var sport = (c.getAttribute('data-sport') || '').toLowerCase(), cat = c.getAttribute('data-cat');
      if (sport === 'entertainment' || sport === 'other') sport = '';
      var teams = (c.getAttribute('data-teams') || '').split('|'), score = 0;
      // A team only counts within one sport (the New York Giants played football and baseball).
      if (who.teams.length && (!sport || sport === who.sport)) who.teams.some(function (t, k) { if (teams.indexOf(t[0]) === -1) return false; score = 100 - k; if (!k && label(c).slice(-t[0].length) === t[0]) score = 200; c.ahShared = t[0]; return true; });
      // Few or none in that sport right now: fill up with other athletes.
      if (!score && who.sport) score = sport === who.sport ? 20 : cat === 'Sports' ? 5 : 0;
      else if (!score) score = !who.cat || cat === who.cat ? 10 : 0;
      if (score) scored.push([score, i, c]);
    });
    return scored.sort(function (a, b) { return b[0] - a[0] || a[1] - b[1]; }).filter(function (s) {
      var n = fold(s[2].querySelector('h3').textContent);
      if (seen[n]) return false;
      return (seen[n] = 1);
    }).slice(0, SHOW);
  }

  function draw() {
    var q = form.elements.q.value.trim(), hits = window.ahSearch.hits();
    var who = fold(q).length > 2 ? about(q, hits) : null;
    var list = who ? pick(who) : [];
    box.hidden = list.length < MIN;
    if (box.hidden) { grid.textContent = ''; return; }
    var main = who.teams[0], allMain = main && list.every(function (s) { return s[0] >= 100; });
    if (list[0][0] === 5) who = { sport: '', cat: '', teams: [] }; // nothing in that sport at all
    var sport = who.sport === 'mma' ? 'MMA' : who.sport;
    head.textContent = allMain ? 'More ' + main[0] + ' signings' : who.teams.length && list[0][0] > 20 ? 'Related signings'
      : sport && list[list.length - 1][0] === 20 ? 'More ' + sport + ' signings' : sport || who.cat ? 'Related signings' : 'Coming up next';
    // The value the Category picker uses ("Baseball"), or '' when it has none for this.
    var what = Array.prototype.map.call(form.elements.what.options, function (o) { return o.value; }).filter(function (v) { return v && v.toLowerCase() === (who.sport || who.cat).toLowerCase(); })[0] || '';
    if (main && list[0][0] >= 100) {
      more.firstElementChild.textContent = 'All ' + main[0] + ' signings';
      more.href = box.getAttribute('data-teams') + main[1] + '/';
    } else {
      more.firstElementChild.textContent = what ? 'All ' + (sport || what.toLowerCase().replace(/s$/, '')) + ' signings' : 'All signings';
      more.href = box.getAttribute('data-events') + (what ? '?what=' + encodeURIComponent(what) : '');
    }
    grid.textContent = '';
    list.forEach(function (s) {
      var c = s[2].cloneNode(true);
      c.hidden = false;
      // Name the team they share with the signer searched, so it's clear why the card is here.
      if (s[0] > 20) c.querySelector('.card-body .eyebrow').textContent = (s[2].getAttribute('data-sport') ? s[2].getAttribute('data-sport') + ' \u00b7 ' : '') + s[2].ahShared;
      grid.appendChild(c);
    });
  }

  // site.js calls this after every change; wait for a pause in the typing.
  window.ahRelated = function () {
    clearTimeout(timer);
    if (fold(form.elements.q.value).length < 3) { box.hidden = true; return; }
    timer = setTimeout(function () { if (index) draw(); else { var l = load(); if (l) l.then(function () { if (index) draw(); }); } }, 350);
  };
  window.ahRelated();
})();
