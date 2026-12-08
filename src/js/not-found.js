// 404 page: "Meanwhile in Newport" tide line from NOAA (station 9435380, South Beach, Yaquina Bay).
// Free public API, no key; if it doesn't answer, the line just stays hidden.
// Count each missing page in Analytics (the address people tried is the event's page location), so old
// bookmarks and links that still get used show up in reports and can be redirected.
if (window.aaTrack) window.aaTrack('page_not_found', { missing_path: location.pathname.slice(0, 100) });

(function () {
  'use strict';
  var el = document.getElementById('tideLine');
  if (!el || !window.fetch) return;
  var p = {};
  new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
  var now = p.year + '-' + p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute;
  var url = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=predictions&application=ardoradventures.com' +
    '&station=9435380&datum=MLLW&time_zone=lst_ldt&units=english&interval=hilo&format=json&begin_date=' + p.year + p.month + p.day + '&range=48';
  var time = function (t) {
    var h = +t.slice(11, 13), m = t.slice(14, 16);
    return (h % 12 || 12) + ':' + m + (h < 12 ? ' AM' : ' PM') + (t.slice(0, 10) === now.slice(0, 10) ? '' : ' tomorrow');
  };
  var ft = function (v) { v = Math.round(v * 10) / 10; return (v > 0 ? '' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + ' ft'; };
  fetch(url).then(function (r) { return r.json(); }).then(function (d) {
    var next = (d.predictions || []).filter(function (x) { return x.t > now; });
    var low = next.filter(function (x) { return x.type === 'L'; })[0], high = next.filter(function (x) { return x.type === 'H'; })[0];
    if (!low || !high) return;
    var v = parseFloat(low.v);
    var first = low.t < high.t ? low : high, second = first === low ? high : low; // whichever comes next goes first
    var name = function (x) { return x.type === 'L' ? 'low' : 'high'; };
    el.innerHTML = '<strong>Meanwhile in Newport:</strong> next ' + name(first) + ' tide at Yaquina Bay is ' + time(first.t) + ' (' + ft(parseFloat(first.v)) + '), then ' +
      name(second) + ' tide ' + time(second.t) + ' (' + ft(parseFloat(second.v)) + '). ' +
      (v <= 0 ? 'A minus tide: great for tide pooling at Yaquina Head. ' : v <= 1 ? 'Low enough for a tide pool walk. ' : '') +
      '<a href="https://tidesandcurrents.noaa.gov/stationhome.html?id=9435380" target="_blank" rel="noopener">NOAA tides</a>';
    el.hidden = false;
  }).catch(function () {});
})();
