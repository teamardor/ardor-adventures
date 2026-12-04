// Sunday plunge line (Rogue Seals, Team Ardor): the tide at plunge time this Sunday, sunrise, and the water
// temperature right now, from NOAA station 9435380 (South Beach, Yaquina Bay). Markup:
//   <p data-plunge data-time="10:00" data-station="9435380" data-lat=".." data-lng=".." hidden></p>
// Sunrise comes from ArdorTide in site.js. A big high tide near plunge time adds a nudge to check data-fb (the Facebook
// group) for this week's spot. If NOAA doesn't answer, the line stays hidden.
(function () {
  'use strict';
  var els = document.querySelectorAll('[data-plunge]');
  if (!els.length || !window.fetch) return;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var p = {};
  new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
  var hhmm = function (t) { var h = +t.slice(11, 13); return (h % 12 || 12) + ':' + t.slice(14, 16) + (h < 12 ? ' AM' : ' PM'); };
  var ft = function (v) { v = Math.round(v * 10) / 10; return (v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + ' ft'; };
  var mins = function (t) { return +t.slice(11, 13) * 60 + +t.slice(14, 16); };

  els.forEach(function (el) {
    var at = el.getAttribute('data-time') || '10:00', st = el.getAttribute('data-station');
    // this Sunday: today if it's Sunday and the plunge hasn't passed (by an hour), otherwise the next one
    var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
    var today = Date.UTC(+p.year, +p.month - 1, +p.day);
    var add = DOW === 0 && +p.hour <= +at.slice(0, 2) ? 0 : (7 - DOW) % 7 || 7;
    var d = new Date(today + add * 864e5), ds = d.toISOString().slice(0, 10), ymd = ds.replace(/-/g, '');
    var label = add === 0 ? "This morning's plunge" : "This Sunday's plunge (" + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate() + ')';
    var base = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?application=ardoradventures.com&station=' + encodeURIComponent(st) +
      '&time_zone=lst_ldt&units=english&format=json';
    Promise.all([
      fetch(base + '&product=predictions&datum=MLLW&interval=hilo&begin_date=' + ymd + '&range=24').then(function (r) { return r.json(); }),
      fetch(base + '&product=water_temperature&date=latest').then(function (r) { return r.json(); }).catch(function () { return {}; }),
    ]).then(function (res) {
      var tides = (res[0].predictions || []), plunge = +at.slice(0, 2) * 60 + +at.slice(3, 5);
      if (!tides.length) return;
      // the tide nearest plunge time sets the scene: near high, near low, or rising/falling toward the next one
      var near = tides.reduce(function (a, b) { return Math.abs(mins(b.t) - plunge) < Math.abs(mins(a.t) - plunge) ? b : a; });
      var next = tides.filter(function (x) { return mins(x.t) > plunge; })[0];
      var gap = Math.abs(mins(near.t) - plunge), scene;
      if (gap <= 60) scene = (near.type === 'H' ? 'high tide' : 'low tide') + ' at ' + hhmm(near.t) + ' (' + ft(+near.v) + ')' + (near.type === 'H' ? ", so the water's right up the beach" : ", so it's a longer walk to the water");
      else if (next) scene = 'tide ' + (next.type === 'H' ? 'rising' : 'falling') + ', ' + (next.type === 'H' ? 'high' : 'low') + ' at ' + hhmm(next.t) + ' (' + ft(+next.v) + ')';
      else scene = (near.type === 'H' ? 'high' : 'low') + ' tide ' + hhmm(near.t) + ' (' + ft(+near.v) + ')';
      var parts = [scene];
      if (window.ArdorTide && ArdorTide.sunrise) parts.push('sunrise ' + ArdorTide.sunrise(ds, +el.getAttribute('data-lat'), +el.getAttribute('data-lng')));
      var w = res[1] && res[1].data && res[1].data[0];
      if (w && w.v) parts.push('Yaquina Bay water ' + Math.round(+w.v) + '°F right now');
      // a big high tide near plunge time (9 ft+, within 90 minutes) often moves us off Nye Beach: point to the group
      var fb = el.getAttribute('data-fb');
      var big = tides.some(function (x) { return x.type === 'H' && +x.v >= 9 && Math.abs(mins(x.t) - plunge) <= 90; });
      el.innerHTML = '<strong>' + label + ':</strong> ' + parts.join(' · ') +
        (big && fb ? '. <strong>Big tide:</strong> check the <a href="' + fb + '" target="_blank" rel="noopener">Facebook group</a> for this week\'s spot.' : '');
      el.hidden = false;
    }).catch(function () {});
  });
})();
