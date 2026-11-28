// RACE|RESULT embeds: <div data-rr-event="420621" data-rr-view="results|participants|live"></div>
// RR's loader must be a static <script> in <head> (it finds its own URL from the tag);
// pages get it by setting "rr": true in their front matter.
// Other scripts can add boxes later and call window.ArdorRR.init(boxes).
(function () {
  function init(boxes) {
    Array.prototype.forEach.call(boxes, function (box) {
      if (box.dataset.rrDone) return;
      if (typeof window.RRPublish !== 'function') {
        box.textContent = 'Results could not load here. Use the RACE|RESULT link instead.';
        return;
      }
      box.dataset.rrDone = '1';
      box.innerHTML = '';
      // RR's base stylesheet (layout, mobile selector, expandable rows) is scoped to .RRPublish;
      // our brand styling in ardor.css sits on top of it under .rr-box.RRPublish.
      box.classList.add('RRPublish', 'embedded');
      var rrp = new window.RRPublish(box, Number(box.dataset.rrEvent), box.dataset.rrView || 'results');
      rrp.ShowTimerLogo = false;
      rrp.ShowInfoText = false;
      watchTable(box);
    });
  }

  // RR redraws the table when the race, list or search changes, so mark the place column
  // (badge + podium colours for 1st-3rd) every time new rows appear.
  var PLACE_HEADER = /^(place|pl\.?|rank|pos\.?|overall|#)$/i;
  function decorate(box) {
    box.querySelectorAll('table.MainTable').forEach(function (table) {
      var heads = table.tHead ? table.tHead.querySelectorAll('th') : [];
      var col = -1;
      heads.forEach(function (th, i) { if (col < 0 && PLACE_HEADER.test(th.textContent.trim())) col = i; });
      if (col < 0) return;
      table.querySelectorAll('tbody tr.Hover').forEach(function (tr) {
        var td = tr.children[col];
        if (!td || td.dataset.rrPlace) return;
        td.dataset.rrPlace = '1';
        td.classList.add('rr-place-cell');
        var n = parseInt(td.textContent, 10);
        if (!n) return;
        var span = document.createElement('span');
        span.className = 'rr-place';
        span.textContent = String(n);
        td.textContent = '';
        td.appendChild(span);
        if (n <= 3) tr.classList.add('rr-podium', 'rr-podium-' + n);
      });
    });
  }
  function watchTable(box) {
    var pending = false;
    new MutationObserver(function () {
      if (pending) return;
      pending = true;
      requestAnimationFrame(function () { pending = false; decorate(box); });
    }).observe(box, { childList: true, subtree: true });
  }
  window.ArdorRR = { init: init };
  init(document.querySelectorAll('[data-rr-event]'));
})();
