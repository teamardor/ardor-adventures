// /live/ hub. Works without a rebuild on race morning: it reads /data/events.json and
// adds any event racing today that the static page did not already show.
// When data/site.json api.enabled is true, it also polls race-day alerts from the AWS API.
(function () {
  var root = document.querySelector('#main .section .container');
  var alerts = document.getElementById('liveAlerts');
  var today = new Date();
  var iso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');

  fetch('/data/events.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (events) {
    events.filter(function (e) { return e.date && e.date <= iso && (e.endDate || e.date) >= iso; }).forEach(function (e) {
      if (document.querySelector('.live-event[data-event="' + e.slug + '"]')) return;
      var art = document.createElement('article');
      art.className = 'live-event mb-5';
      art.dataset.event = e.slug;
      var h = document.createElement('h2'); h.className = 'section-title'; h.textContent = e.name;
      var a = document.createElement('a'); a.href = e.url; a.textContent = 'Event info';
      art.append(h, a);
      if (e.raceresultEventId) {
        var box = document.createElement('div');
        box.className = 'rr-box mt-3'; box.dataset.rrEvent = e.raceresultEventId; box.dataset.rrView = 'live';
        art.append(box);
      }
      root.prepend(art);
    });
    if (window.ArdorRR) window.ArdorRR.init(document.querySelectorAll('[data-rr-event]'));
  }).catch(function () {});

  // Race-day alerts (API returns [{level:"info|warning|danger", text:"..."}])
  var api = alerts && alerts.dataset.api;
  if (!api) return;
  var load = function () {
    fetch(api + '/alerts', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (list) {
      alerts.innerHTML = '';
      (list || []).forEach(function (al) {
        var d = document.createElement('div');
        d.className = 'alert alert-' + (/^(info|warning|danger)$/.test(al.level) ? al.level : 'info');
        d.textContent = al.text;
        alerts.append(d);
      });
      alerts.hidden = !list || !list.length;
    }).catch(function () {});
  };
  load();
  setInterval(load, 60000);
})();
