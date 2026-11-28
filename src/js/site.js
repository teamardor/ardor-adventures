// Small site-wide behaviours. No dependencies besides Bootstrap's bundle.
(function () {
  // Navbar shadow after scrolling
  var nav = document.querySelector('.site-nav');
  if (nav) {
    var onScroll = function () { nav.classList.toggle('scrolled', window.scrollY > 20); };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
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

  // Simple text filter: <input data-filter-target=".item"> with items carrying data-filter-text
  document.querySelectorAll('[data-filter-target]').forEach(function (input) {
    var items = document.querySelectorAll(input.dataset.filterTarget);
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase();
      items.forEach(function (it) { it.hidden = q && (it.dataset.filterText || it.textContent).toLowerCase().indexOf(q) === -1; });
    });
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
