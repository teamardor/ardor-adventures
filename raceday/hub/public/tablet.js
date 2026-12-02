// Tablet kiosk: self check-in before the races, "Find your result" after.
// The hub decides the mode (control page, or automatically 15 minutes after the last start).
(function () {
  var app = document.getElementById('app'), title = document.getElementById('title');
  var cfg = null, mode = null, idle = null;
  // which tablet this is (open once as /tablet?kiosk=2; remembered): decides which label printer it uses
  var kq = new URLSearchParams(location.search).get('kiosk');
  if (kq) localStorage.setItem('hubKiosk', kq);
  var kiosk = localStorage.getItem('hubKiosk') || '';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var api = function (url, opts) { return fetch(url, opts).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong'); return j; }); }); };
  var post = function (url, data) { return api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }); };
  var race = function (name) { return (cfg.races || []).filter(function (r) { return r.name === name; })[0] || { name: name, color: '#003366', bibs: [0, 0] }; };
  // back to the start screen when nobody has touched the tablet for a while
  function resetAfter(sec) { clearTimeout(idle); idle = setTimeout(home, sec * 1000); }
  ['pointerdown', 'keydown'].forEach(function (ev) { document.addEventListener(ev, function () { if (idle) resetAfter(45); }); });

  function home() { clearTimeout(idle); idle = null; if (mode === 'results') resultsHome(); else checkinHome(); }

  // ------------------------------------------------------------- shared search screen
  function searchScreen(o) {
    app.innerHTML = '<h1 class="tb-h1">' + esc(o.h1) + '</h1><p class="tb-sub">' + esc(o.sub) + '</p>' +
      '<input class="tb-input" id="q" type="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="' + esc(o.placeholder) + '"' + (o.numeric ? ' inputmode="search"' : '') + '>' +
      '<div class="tb-list" id="list"></div>';
    var q = document.getElementById('q'), list = document.getElementById('list'), t = null, seq = 0;
    q.addEventListener('input', function () {
      clearTimeout(t);
      var v = q.value.trim();
      if (v.length < (o.min || 2)) { list.innerHTML = ''; return; }
      t = setTimeout(function () {
        var my = ++seq;
        api(o.url + encodeURIComponent(v)).then(function (rows) {
          if (my !== seq) return;
          list.innerHTML = rows.length ? '' : '<p class="tb-empty">' + esc(o.none) + '</p>';
          rows.forEach(function (r) { var b = o.row(r); b.addEventListener('click', function () { o.pick(r); }); list.append(b); });
        }).catch(function () { list.innerHTML = '<p class="tb-empty">The hub is not answering. Please see a volunteer.</p>'; });
      }, 180);
    });
    setTimeout(function () { q.focus(); }, 50);
  }
  function item(html, color) { var b = document.createElement('button'); b.className = 'tb-item'; b.style.setProperty('--c', color); b.innerHTML = html; return b; }

  // ------------------------------------------------------------- check-in
  function checkinHome() {
    title.textContent = 'Check in';
    searchScreen({
      h1: 'Welcome! Let’s check you in', sub: 'Type your first or last name.', placeholder: 'Your name', url: '/api/participants/search?q=',
      none: 'No match yet. Try your last name, or see a volunteer if you registered today.',
      row: function (r) {
        var c = race(r.race).color;
        return item('<span><strong>' + esc(r.name) + '</strong><small>' + esc(r.race) + (r.city ? ' · ' + esc(r.city) : '') + '</small></span>' +
          (r.checkedIn ? '<span class="tb-tag is-done">Bib ' + esc(r.bib) + '</span>' : '<span class="tb-tag">' + esc(race(r.race).short || r.race) + '</span>'), c);
      },
      pick: function (r) { resetAfter(45); api('/api/participant?id=' + encodeURIComponent(r.id)).then(hello).catch(function (e) { alert(e.message); }); },
    });
  }

  function hello(p) {
    var rc = race(p.race);
    if (p.checkedIn) return done(p, p.bib, true);
    var bib = '';
    app.innerHTML = '<button class="tb-back" id="back">← Not you?</button><div class="tb-hello"><div>' +
      '<h1>Hi ' + esc(p.first) + '!</h1><p class="tb-greet">' + esc(p.greeting.line) + '</p>' + (p.greeting.last ? '<p class="tb-last">Last time: ' + esc(p.greeting.last) + '</p>' : '<p class="tb-last"></p>') +
      '<div class="tb-race" style="--c:' + esc(rc.color) + '"><strong>' + esc(p.race) + '</strong></div>' +
      '<p class="tb-step"><b>1.</b> Take the <b>top bib</b> from the <b style="color:' + esc(rc.color) + '">' + esc(p.race) + '</b> pile (numbers ' + rc.bibs[0] + '–' + rc.bibs[1] + ').<br><b>2.</b> Type its number and tap <b>That’s my bib</b>.</p>' +
      (p.shirt ? '<div class="tb-shirt">👕 Your race shirt: <b>' + esc(p.shirt) + '</b>. Pick it up at the shirt table.</div>' : '') +
      '</div><div><div class="kp-display is-empty" id="disp">Bib number</div><div class="kp" id="kp"></div><button class="btn-go" id="go" disabled>That’s my bib</button><div class="tb-err" id="err" hidden></div></div></div>';
    var disp = document.getElementById('disp'), go = document.getElementById('go'), err = document.getElementById('err');
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].forEach(function (k) {
      var b = document.createElement('button'); b.textContent = k; b.type = 'button';
      b.addEventListener('click', function () {
        if (k === 'C') bib = ''; else if (k === '⌫') bib = bib.slice(0, -1); else if (bib.length < 5) bib += k;
        disp.textContent = bib || 'Bib number'; disp.classList.toggle('is-empty', !bib); go.disabled = !bib; err.hidden = true;
      });
      document.getElementById('kp').append(b);
    });
    document.getElementById('back').addEventListener('click', home);
    go.addEventListener('click', function () {
      go.disabled = true;
      post('/api/checkin', { id: p.id, bib: bib, kiosk: kiosk }).then(function (r) { done(p, r.bib, false, r.label); })
        .catch(function (e) { err.textContent = e.message; err.hidden = false; go.disabled = false; });
    });
  }

  function labelNote(l) {
    if (!l || l.off) return '';
    if (l.ok) return '<p class="tb-label">Your name label is printing ' + (l.here ? 'right here' : '<b>at the other table</b>') + '. Stick it on the white panel of your bib.</p>';
    return '<p class="tb-label is-bad">Your name label didn’t print. A volunteer can print it for you.</p>';
  }
  function done(p, bib, already, label) {
    app.innerHTML = '<div class="tb-done"><div class="check">✓</div><div class="big">Bib ' + esc(bib) + '</div>' +
      '<p><strong>' + (already ? 'You’re already checked in, ' : 'You’re all set, ') + esc(p.first) + '!</strong></p>' +
      '<p>Pin your bib on the <b>front</b>, flat and easy to see. Your timing chip is on the back: please don’t fold or cover it.</p>' +
      (already ? '' : labelNote(label)) + (p.shirt && !already ? '<p>Your shirt (' + esc(p.shirt) + ') is at the shirt table.</p>' : '') +
      '<p style="margin-top:2rem"><button class="btn-alt" id="next">Next runner</button></p></div>';
    document.getElementById('next').addEventListener('click', home);
    resetAfter(10);
  }

  // ------------------------------------------------------------- results
  function resultsHome() {
    title.textContent = 'Find your result';
    searchScreen({
      h1: 'Find your result', sub: 'Type your name or bib number.', placeholder: 'Name or bib', url: '/api/results/search?q=', min: 1,
      none: 'No result yet. If you just finished, give it a minute and try again.',
      row: function (r) {
        var c = race(r.race).color;
        if (r.pending) return item('<span><strong>' + esc(r.name) + '</strong><small>' + esc(r.race) + '</small></span><span class="tb-tag">Not finished yet</span>', '#9aa4b2');
        return item('<span><strong>' + esc(r.name) + '</strong><small>' + esc(r.race) + ' · Bib ' + esc(r.bib) + '</small></span><span class="tb-tag">' + esc(r.time) + '</span>', c);
      },
      pick: function (r) { if (!r.pending) result(r); },
    });
  }

  function result(r) {
    var rc = race(r.race);
    var places = [];
    if (r.place) places.push(['Overall', r.place]);
    if (r.genderPlace) places.push([/^f/i.test(r.gender || '') ? 'Women' : 'Men', r.genderPlace]);
    if (r.ag && r.agPlace) places.push([r.ag, r.agPlace]);
    app.innerHTML = '<button class="tb-back" id="back">← Search again</button><div class="rs-card"><div class="rs-main" style="--c:' + esc(rc.color) + '">' +
      '<h1>' + esc(r.name) + '</h1><p class="rs-meta">' + esc(r.race) + ' · Bib ' + esc(r.bib) + (r.city ? ' · ' + esc(r.city) : '') + '</p>' +
      '<div class="rs-label">Your time</div><div class="rs-time">' + esc(r.time) + '</div>' + (r.pace ? '<p class="rs-meta">' + esc(r.pace) + ' per mile</p>' : '') +
      '<div class="rs-places">' + places.map(function (x) { return '<div><span class="rs-label">' + esc(x[0]) + '</span><strong>' + esc(x[1]) + '</strong></div>'; }).join('') + '</div>' +
      '<p class="rs-note">Results may still change until they’re final.</p></div>' +
      '<div class="rs-side"><div id="qr"></div><p><b>On your phone:</b> scan for your result, finisher card and photos.</p>' +
      (cfg.printEnabled !== false ? '<button class="btn-go" id="print">Print my result</button><p id="pmsg"></p>' : '') + '</div></div>';
    document.getElementById('back').addEventListener('click', home);
    fetch('/api/qr?bib=' + encodeURIComponent(r.bib)).then(function (x) { return x.text(); }).then(function (svg) { document.getElementById('qr').innerHTML = svg; });
    var pb = document.getElementById('print');
    if (pb) pb.addEventListener('click', function () {
      pb.disabled = true;
      post('/api/print', { bib: r.bib }).then(function () { document.getElementById('pmsg').textContent = 'Printing now: grab it at the printer.'; })
        .catch(function (e) { document.getElementById('pmsg').textContent = e.message; });
    });
    resetAfter(60);
  }

  // ------------------------------------------------------------- start + live mode switch
  function setMode(m) { if (m === mode) return; mode = m; home(); }
  api('/api/config').then(function (c) {
    cfg = c;
    if (kiosk) document.querySelector('.tb-top').insertAdjacentHTML('beforeend', '<span class="tb-kiosk">Kiosk ' + esc(kiosk) + '</span>');
    setMode(c.mode);
  });
  var es = new EventSource('/api/stream');
  es.addEventListener('mode', function (e) { setMode(JSON.parse(e.data).mode); });
})();
