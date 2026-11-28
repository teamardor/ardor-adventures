// Small site-wide behaviours. No dependencies besides Bootstrap's bundle.
(function () {
  // Navbar shadow after scrolling
  var nav = document.querySelector('.site-nav');
  if (nav) {
    var onScroll = function () { nav.classList.toggle('scrolled', window.scrollY > 20); };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // Event sub-menu scrolls sideways on phones: bring the current page's tab into view
  var activeTab = document.querySelector('.event-subnav .nav-link.active');
  if (activeTab) {
    var bar = activeTab.closest('.nav');
    bar.scrollLeft = activeTab.offsetLeft - (bar.clientWidth - activeTab.offsetWidth) / 2;
  }

  // Countdown labels: keep "N days to go" correct even if the page was built days ago
  document.querySelectorAll('[data-countdown]').forEach(function (el) {
    var p = el.dataset.countdown.split('-').map(Number);
    var race = new Date(p[0], p[1] - 1, p[2]);
    var now = new Date(); now.setHours(0, 0, 0, 0);
    var days = Math.round((race - now) / 86400000);
    if (days > 1) el.textContent = days + ' days to go';
    else if (days === 1) el.textContent = 'Tomorrow!';
    else if (days === 0) el.textContent = 'Race day!';
    else el.hidden = true;
  });

  // Text filter: <input data-filter-target=".item" data-filter-empty="#msg">; items carry data-filter-text.
  // Every typed word must match ("shamrock 2024"); year chips matching a typed year are highlighted.
  document.querySelectorAll('[data-filter-target]').forEach(function (input) {
    var items = document.querySelectorAll(input.dataset.filterTarget);
    var empty = input.dataset.filterEmpty && document.querySelector(input.dataset.filterEmpty);
    var apply = function () {
      var words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      var shown = 0;
      items.forEach(function (it) {
        var text = (it.dataset.filterText || it.textContent).toLowerCase();
        var ok = words.every(function (w) { return text.indexOf(w) !== -1; });
        it.hidden = !ok;
        if (ok) shown++;
        it.querySelectorAll('.year-chips a').forEach(function (a) {
          a.classList.toggle('match', words.indexOf(a.textContent.trim()) !== -1);
        });
      });
      if (empty) empty.hidden = shown > 0;
    };
    input.addEventListener('input', apply);
    var q = new URLSearchParams(location.search).get('q');
    if (q) { input.value = q; apply(); }
  });

  // Contact form (only rendered when the AWS API is enabled in data/site.json)
  document.querySelectorAll('form[data-api]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!form.checkValidity()) { form.classList.add('was-validated'); return; }
      var status = form.querySelector('.form-status');
      var body = Object.fromEntries(new FormData(form));
      status.textContent = 'Sending…';
      fetch(form.dataset.api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { if (!r.ok) throw new Error(r.status); form.reset(); status.textContent = 'Thanks! We will get back to you soon.'; })
        .catch(function () { status.textContent = 'Sorry, that did not send. Please email us instead.'; });
    });
  });
})();
