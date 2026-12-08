// Runner search on /results/: finds a name across every archived year.
// The index (/data/runner-index.json) is only downloaded once someone starts typing.
(function () {
  var input = document.getElementById('runnerSearch');
  var out = document.getElementById('runnerResults');
  if (!input || !out) return;
  var index = null, loading = null, counted = false;
  var fold = function (s) { return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); };

  function load() {
    if (!loading) {
      loading = fetch('/data/runner-index.json').then(function (r) { return r.json(); }).then(function (data) {
        data.rows.forEach(function (row) { row.push(fold(row[0])); });
        index = data;
      });
    }
    return loading;
  }

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function render() {
    var words = fold(input.value).trim().split(/\s+/).filter(Boolean);
    out.innerHTML = '';
    if (!words.length || input.value.trim().length < 3) { out.hidden = true; return; }
    out.hidden = false;
    if (!counted && window.aaTrack) { counted = true; window.aaTrack('results_search', { search_type: 'runner' }); }
    if (!index) { out.append(el('p', 'text-body-secondary', 'Searching…')); return; }
    var hits = index.rows.filter(function (row) {
      var name = row[7];
      return words.every(function (w) { return name.indexOf(w) !== -1; });
    });
    if (!hits.length) {
      out.append(el('p', 'runner-results__empty', 'Nothing in this tide pool for “' + input.value.trim() + '”. Check the spelling, try just a last name, or browse an event below.'));
      return;
    }
    hits.sort(function (a, b) { return a[0].localeCompare(b[0]) || b[2] - a[2]; });
    var people = new Set(hits.map(function (h) { return h[0]; })).size;
    out.append(el('p', 'runner-results__count', hits.length + ' result' + (hits.length === 1 ? '' : 's') + (people > 1 ? ' for ' + people + ' runners' : '')));
    var table = el('table', 'table runner-results__table');
    var head = table.createTHead().insertRow();
    ['Runner', 'Event', 'Year', 'Race', 'Place', 'Time'].forEach(function (h) { var th = el('th', null, h); th.scope = 'col'; head.append(th); });
    var body = table.createTBody();
    hits.slice(0, 150).forEach(function (h) {
      var ev = index.events[h[1]];
      var tr = body.insertRow();
      var nameCell = tr.insertCell();
      var a = el('a', null, h[0]);
      a.href = '/events/' + ev[0] + '/results/' + h[2] + '/?find=' + encodeURIComponent(h[0]) + '&race=' + encodeURIComponent(h[3]);
      nameCell.append(a);
      tr.insertCell().textContent = ev[1];
      tr.insertCell().textContent = h[2];
      tr.insertCell().textContent = h[3];
      tr.insertCell().textContent = h[4] || '–';
      tr.insertCell().textContent = h[5];
    });
    var wrap = el('div', 'table-responsive');
    wrap.append(table);
    out.append(wrap);
    if (hits.length > 150) out.append(el('p', 'small text-body-secondary', 'Showing the first 150. Add more of the name to narrow it down.'));
  }

  var timer;
  input.addEventListener('focus', load, { once: true });
  input.addEventListener('input', function () {
    clearTimeout(timer);
    timer = setTimeout(function () { load().then(render); render(); }, 150);
  });
  var q = new URLSearchParams(location.search).get('runner');
  if (q) { input.value = q; load().then(render); }
})();
