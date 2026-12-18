// Installable app: registers the offline worker (/sw.js) and offers "Add to Home Screen".
// Android/Chrome get a one-tap Install button; iPhone/iPad get the Share → Add to Home Screen steps,
// both in the bar that slides up from the bottom of the screen on phones.
(function () {
  var root = document.documentElement;
  var base = root.getAttribute('data-base') || '';
  var standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone) root.classList.add('is-app');

  // Service workers need HTTPS (localhost is allowed for testing).
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register(base + '/sw.js', { scope: base + '/', updateViaCache: 'none' }).catch(function () {});
    });
  }

  // Logged-in members: "Log In" in the header becomes a highlighted "Hi, <first name>" (or
  // "My Account") and the footer link "My Account". Same 72-hour rule as account.js.
  function loginState() {
    var s = null, first = '';
    try { s = JSON.parse(localStorage.getItem('ah-session') || 'null'); first = localStorage.getItem('ah-first-name') || ''; } catch (e) { s = null; }
    var ok = !!(s && s.access_token && (!s.signed_in_at || Date.now() / 1000 - s.signed_in_at <= 72 * 3600));
    Array.prototype.forEach.call(document.querySelectorAll('[data-login-link]'), function (a) {
      var label = a.querySelector('[data-login-label]');
      if (!label) return;
      a.classList.toggle('is-logged-in', ok);
      label.textContent = !ok ? 'Log In' : (first && !a.hasAttribute('data-login-short') ? 'Hi, ' + first : 'My Account');
      if (ok) a.setAttribute('aria-label', 'My account'); else a.removeAttribute('aria-label');
    });
  }
  loginState();
  window.addEventListener('ah-login', loginState);
  window.addEventListener('storage', function (e) { if (!e.key || e.key === 'ah-session' || e.key === 'ah-first-name') loginState(); });

  var ua = navigator.userAgent;
  var ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var android = /Android/i.test(ua);
  var inApp = /FBAN|FBAV|FB_IAB|Instagram|Line\/|TikTok|musical_ly|Snapchat|Twitter/i.test(ua);
  var deferred = null;
  var KEY = 'ah-install-dismissed';

  function dismissedRecently() {
    try { var t = Number(localStorage.getItem(KEY)); return t > 0 && Date.now() - t < 14 * 864e5; } catch (e) { return false; }
  }
  function rememberDismiss() {
    try { localStorage.setItem(KEY, String(Date.now())); } catch (e) {}
  }

  var SHARE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M7 10H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-1"/></svg>';
  var ADD = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/></svg>';
  var IOS_STEPS = '<ol class="app-steps"><li>Tap <strong>Share</strong> ' + SHARE + ' in Safari. Don\'t see it? Tap <strong>•••</strong> or <strong>☰</strong> to open the menu, then tap Share.</li><li>Scroll down and tap <strong>Add to Home Screen</strong> ' + ADD + '</li><li>Tap <strong>Add</strong>. Autograph Hero opens full screen from your home screen.</li></ol>';

  function install() {
    if (!deferred) return Promise.resolve('unavailable');
    deferred.prompt();
    return deferred.userChoice.then(function (c) { deferred = null; refreshButtons(); return c.outcome; });
  }

  // "Get the app" page: show the right steps or button for this device.
  function refreshButtons() {
    var panel = document.querySelector('[data-app-panel]');
    if (!panel) return;
    var html;
    if (standalone) html = '<p class="app-done">You are using the app. Nice.</p>';
    else if (deferred) html = '<button type="button" class="btn btn-accent" data-install>Install Autograph Hero</button>';
    else if (inApp) html = '<p class="app-note">You are in an app\'s built-in browser. Open this page in ' + (ios ? 'Safari' : 'Chrome') + ' (tap ••• or ⋮, then "Open in browser") to install.</p>';
    else if (ios) html = '<div class="app-card"><p class="eyebrow accent">On this iPhone</p>' + IOS_STEPS + '</div>';
    else if (android) html = '<div class="app-card"><p class="eyebrow accent">On this phone</p><ol class="app-steps"><li>Open this page in <strong>Chrome</strong> and tap the <strong>⋮</strong> menu.</li><li>Tap <strong>Add to home screen</strong>, then <strong>Install</strong>.</li></ol></div>';
    else html = '<p class="app-note">Open <strong>autographhero.com/app/</strong> on your phone to add Autograph Hero to your home screen.</p>';
    panel.innerHTML = html;
    var btn = panel.querySelector('[data-install]');
    if (btn) btn.addEventListener('click', install);
  }

  // The bar that slides up from the bottom on phones once the header scrolls away (built into
  // every page as .submit-bar, shown and hidden by its own script). When the app can be installed,
  // it asks for that instead of "Submit A Signing"; closing it brings the submit bar back.
  var NO_INSTALL = /\/(app|add|signup|admin|offline|unsubscribe|reminder)\/$/;
  var bar = document.querySelector('.submit-bar');
  var submitHtml = bar ? bar.innerHTML : '';
  function canAsk() {
    return !standalone && !dismissedRecently() && !NO_INSTALL.test(location.pathname) && ((ios && !inApp) || (android && deferred));
  }
  function showSubmit() {
    if (!bar || !bar.classList.contains('is-install')) return;
    bar.classList.remove('is-install');
    bar.removeAttribute('aria-label');
    bar.innerHTML = submitHtml;
  }
  function showInstall() {
    if (!bar || bar.classList.contains('is-install') || !canAsk()) return;
    bar.classList.add('is-install');
    bar.setAttribute('aria-label', 'Install the Autograph Hero app');
    bar.innerHTML =
      '<div class="flyup-steps" hidden>' + IOS_STEPS + '</div>' +
      '<div class="flyup-row">' +
      '<img src="' + base + '/assets/app/icon-192.png" alt="" width="40" height="40">' +
      '<span class="flyup-copy"><strong>Get the app</strong><span>Free. Signings one tap away.</span></span>' +
      (android && deferred
        ? '<button type="button" class="btn btn-accent btn-sm" data-act="install">Install</button>'
        : '<button type="button" class="btn btn-accent btn-sm" data-act="how" aria-expanded="false">How to install</button>') +
      '<button type="button" class="flyup-close" data-act="close" aria-label="Not now"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
      '</div>';
  }
  if (bar) {
    bar.addEventListener('click', function (e) {
      var act = e.target.closest('[data-act]');
      if (!act || !bar.classList.contains('is-install')) return;
      var a = act.getAttribute('data-act');
      if (a === 'close') { rememberDismiss(); showSubmit(); }
      if (a === 'install') install().then(function (o) { if (o === 'dismissed') rememberDismiss(); if (o !== 'unavailable') showSubmit(); });
      if (a === 'how') {
        var steps = bar.querySelector('.flyup-steps');
        steps.hidden = !steps.hidden;
        act.textContent = steps.hidden ? 'How to install' : 'Hide steps';
        act.setAttribute('aria-expanded', String(!steps.hidden));
      }
    });
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    refreshButtons();
    showInstall();
  });
  window.addEventListener('appinstalled', function () {
    deferred = null;
    showSubmit();
  });

  refreshButtons();
  if (ios) showInstall();
})();

// Home page fan pass: "Sign Up" opens /signup/ with the favorite in the address (?fav=) and the
// email handed over in sessionStorage ('ah-signup-email'), so the email never shows up in the URL,
// browser history or server logs. assets/forms.js fills it in on /signup/.
(function () {
  var form = document.querySelector('form.pass-form');
  if (!form) return;
  form.addEventListener('submit', function () {
    var email = form.querySelector('#pass-email');
    var v = email ? String(email.value || '').trim() : '';
    try {
      if (v) sessionStorage.setItem('ah-signup-email', v);
      else sessionStorage.removeItem('ah-signup-email');
    } catch (e) {}
  });
})();

// State pickers on the home page and /events/: once a state is chosen, show one link to its
// state page (the option carries data-path / data-name). assets/site.js may have set the
// picker from the address bar before this runs, so it's checked once at start too.
(function () {
  var pickers = document.querySelectorAll('select[data-state-link]');
  Array.prototype.forEach.call(pickers, function (sel) {
    var box = document.getElementById(sel.getAttribute('data-state-link'));
    var a = box && box.querySelector('a');
    if (!a) return;
    function update() {
      var o = sel.options[sel.selectedIndex];
      var path = o && o.getAttribute('data-path');
      box.hidden = !path;
      if (!path) return;
      a.href = path;
      a.textContent = 'See the ' + (o.getAttribute('data-name') || o.textContent) + ' page →';
    }
    sel.addEventListener('change', update);
    if (sel.form) sel.form.addEventListener('reset', function () { setTimeout(update, 0); });
    update();
  });
})();

// "Jump to a state" on state pages: choosing a state opens its page. Without this script the
// form goes to /states/, which lists every state.
(function () {
  var form = document.querySelector('form[data-state-jump]');
  if (!form) return;
  var sel = form.querySelector('select');
  sel.addEventListener('change', function () {
    if (sel.value) location.href = sel.value;
  });
  form.addEventListener('submit', function (e) {
    if (sel.value) { e.preventDefault(); location.href = sel.value; }
  });
})();

// Hub page Sport + Sort dropdowns (sortBar() in build.mjs). Soonest = built order; cards with no price go last.
(() => {
  const tools = document.querySelector('[data-hub-tools]');
  const grid = tools && tools.closest('section').querySelector('.grid');
  if (!grid) return;
  const cards = [...grid.querySelectorAll('.card:not(.card-ad)')];
  const ads = [...grid.querySelectorAll('.card-ad:not(.card-ebay)')];
  const ebay = grid.querySelector('.card-ebay');
  // Put signing cards back in the new order with the eBay card in spot 3 and the AdSense ads in spots 8, 20, 32…
  const place = (list) => {
    let a = 0;
    list.forEach((c, i) => {
      if (i >= 7 && (i - 7) % 12 === 0 && ads[a]) grid.appendChild(ads[a++]);
      if (i === 2 && ebay) grid.appendChild(ebay);
      grid.appendChild(c);
    });
    if (ebay && list.length < 3) grid.appendChild(ebay);
  };
  const num = (c, k) => (c.dataset[k] ? Number(c.dataset[k]) : null);
  const byPrice = (dir) => [...cards].sort((a, b) => {
    const x = num(a, 'price'), y = num(b, 'price');
    if (x === null || y === null) return (x === null) - (y === null);
    return (x - y) * dir;
  });
  const order = {
    soon: () => cards,
    recent: () => [...cards].sort((a, b) => (num(b, 'added') || 0) - (num(a, 'added') || 0)),
    low: () => byPrice(1),
    high: () => byPrice(-1),
  };
  const sport = tools.querySelector('[data-sport-pick]');
  const sort = tools.querySelector('[data-sort-pick]');
  tools.hidden = false;
  sort.addEventListener('change', () => place(order[sort.value]()));
  const team = tools.querySelector('[data-team-pick]');
  const filter = () => {
    cards.forEach((c) => {
      c.hidden = !!((sport && sport.value && c.dataset.sport !== sport.value) || (team && team.value && !(c.dataset.teams || '').split('|').includes(team.value)));
    });
    // Ads only between enough results (same rule as /events/): an AdSense card needs 7 shown signings since
    // the previous ad and one after it; the eBay card needs one signing shown.
    const shown = cards.filter((c) => !c.hidden).length;
    let seen = 0, sinceAd = 0;
    [...grid.children].forEach((el) => {
      if (el.classList.contains('card-ebay')) el.hidden = shown === 0;
      else if (el.classList.contains('card-ad')) {
        const on = sinceAd >= 7 && shown - seen >= 1;
        el.hidden = !on;
        if (on) sinceAd = 0;
      } else if (el.classList.contains('card') && !el.hidden) { seen++; sinceAd++; }
    });
  };
  if (sport) sport.addEventListener('change', filter);
  if (team) team.addEventListener('change', filter);
})();

// Join pop-up: new, logged-out visitors get a "Sign up / Log in" box once, a few seconds into
// their visit (markup from gateBox() in build.mjs). Closing it hides it for 14 days
// (localStorage 'ah-gate-closed'). Sign up hands the email (sessionStorage, as the fan pass does)
// and favorites (?fav=) to /signup/; Log in uses the same password login as /account/.
(function () {
  var gate = document.querySelector('[data-gate]');
  if (!gate) return;
  var KEY = 'ah-gate-closed', DAYS = 14;
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function loggedIn() {
    var s = null;
    try { s = JSON.parse(get('ah-session') || 'null'); } catch (e) {}
    return !!(s && s.access_token && (!s.signed_in_at || Date.now() / 1000 - s.signed_in_at <= 72 * 3600));
  }
  var closed = Number(get(KEY) || 0);
  // Members never see it, even after their 72-hour login runs out (any saved login or member name = a member).
  if (get('ah-session') || get('ah-first-name') || get('ah-favorites') || get('ah-member')) return;
  if (loggedIn() || get('ah-nocount') || (closed && Date.now() - closed < DAYS * 864e5)) return;
  if (document.documentElement.classList.contains('is-app') && get('ah-gate-app')) return;

  var lastFocus = null;
  function open() {
    if (loggedIn()) return;
    lastFocus = document.activeElement;
    gate.hidden = false;
    document.documentElement.classList.add('gate-open');
    var f = gate.querySelector('#gate-email');
    if (f) f.focus();
  }
  function close() {
    gate.hidden = true;
    document.documentElement.classList.remove('gate-open');
    set(KEY, String(Date.now()));
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  Array.prototype.forEach.call(gate.querySelectorAll('[data-gate-close]'), function (b) { b.addEventListener('click', close); });
  gate.addEventListener('click', function (e) { if (e.target === gate) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !gate.hidden) close(); });

  // Tabs
  var tabs = gate.querySelectorAll('[data-gate-tab]');
  Array.prototype.forEach.call(tabs, function (t) {
    t.addEventListener('click', function () {
      var name = t.getAttribute('data-gate-tab');
      Array.prototype.forEach.call(tabs, function (o) { o.setAttribute('aria-pressed', String(o === t)); });
      Array.prototype.forEach.call(gate.querySelectorAll('[data-gate-form]'), function (f) { f.hidden = f.getAttribute('data-gate-form') !== name; });
    });
  });

  // Favorites quick picks
  var picked = [];
  var count = gate.querySelector('[data-gate-count]');
  function showCount() {
    count.textContent = picked.length ? picked.length + ' selected \u00b7 we\u2019ll email you about their signings' : 'Pick a few to get signing alerts';
  }
  Array.prototype.forEach.call(gate.querySelectorAll('[data-gate-pick]'), function (b) {
    b.addEventListener('click', function () {
      var n = b.getAttribute('data-gate-pick');
      var i = picked.indexOf(n);
      if (i < 0) picked.push(n); else picked.splice(i, 1);
      var on = i < 0;
      b.setAttribute('aria-pressed', String(on));
      b.textContent = (on ? '\u2713 ' : '+ ') + n;
      showCount();
    });
  });

  // Sign up → /signup/ with favorites in the address and the email in sessionStorage.
  gate.querySelector('[data-gate-form="signup"]').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = gate.querySelector('#gate-email');
    var v = String(email.value || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { email.focus(); email.setCustomValidity('Please enter a valid email address.'); email.reportValidity(); email.setCustomValidity(''); return; }
    var typed = String(gate.querySelector('#gate-fav').value || '').trim();
    var favs = picked.slice();
    if (typed && favs.indexOf(typed) < 0) favs.push(typed);
    if (!favs.length) { var fi = gate.querySelector('#gate-fav'); fi.focus(); count.textContent = 'Please pick or type at least one favorite.'; return; }
    try { sessionStorage.setItem('ah-signup-email', v); } catch (err) {}
    set(KEY, String(Date.now()));
    var qs = favs.map(function (f) { return 'fav=' + encodeURIComponent(f); }).join('&');
    location.href = gate.getAttribute('data-signup') + (qs ? '?' + qs : '');
  });

  // Log in: Supabase password login, saved like account.js does.
  var lf = gate.querySelector('[data-gate-form="login"]');
  var st = lf.querySelector('[data-gate-status]');
  function say(m) { st.hidden = !m; st.textContent = m || ''; }
  lf.addEventListener('submit', function (e) {
    e.preventDefault();
    var email = lf.elements.email.value.trim(), pw = lf.elements.password.value;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { lf.elements.email.focus(); say('Please enter a valid email address.'); return; }
    if (!pw) { lf.elements.password.focus(); say('Please enter your password.'); return; }
    var b = lf.querySelector('button[type="submit"]');
    b.disabled = true; say('Logging in\u2026');
    fetch(gate.getAttribute('data-supabase') + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { apikey: gate.getAttribute('data-key'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: pw }),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok || !j.access_token) {
          say(r.status === 429 ? 'Too many tries. Wait a few minutes, then try again.' : 'Wrong email or password.');
          return;
        }
        var now = Math.floor(Date.now() / 1000);
        set('ah-session', JSON.stringify({ access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || now + (j.expires_in || 3600), signed_in_at: now }));
        set('ah-member', '1');
        lf.elements.password.value = '';
        gate.hidden = true;
        document.documentElement.classList.remove('gate-open');
        try { window.dispatchEvent(new Event('ah-login')); } catch (err) {}
      });
    }).catch(function () { say("We couldn't reach the server. Check your connection and try again."); })
      .then(function () { b.disabled = false; });
  });

  // Show it after 6 seconds, or when the visitor starts to leave on desktop, whichever is first.
  var timer = setTimeout(open, 6000);
  document.addEventListener('mouseout', function once(e) {
    if (!e.relatedTarget && e.clientY <= 0) { clearTimeout(timer); document.removeEventListener('mouseout', once); open(); }
  });
})();
