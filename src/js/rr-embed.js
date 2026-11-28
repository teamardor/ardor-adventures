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
      prefill(box);
    });
  }

  // ?find=<name>&race=<race> (links from the runner search): pick the race, then run RR's search.
  function prefill(box) {
    var params = new URLSearchParams(location.search);
    var find = params.get('find'), race = params.get('race');
    if (!find) return;
    var wait = function (test, ms) {
      return new Promise(function (resolve) {
        var t0 = Date.now();
        (function poll() { var v = test(); if (v || Date.now() - t0 > ms) resolve(v); else setTimeout(poll, 150); })();
      });
    };
    wait(function () { return box.querySelector('.ListControlSearch input') && box.querySelector('table.MainTable'); }, 15000)
      .then(function (ready) {
        if (!ready) return;
        var select = box.querySelector('select#Contest');
        if (race && select) {
          var opt = Array.prototype.find.call(select.options, function (o) { return o.textContent.trim().toLowerCase() === race.toLowerCase(); });
          if (opt && select.value !== opt.value) {
            var oldTable = box.querySelector('table.MainTable');
            select.value = opt.value;
            select.dispatchEvent(new Event('change', { bubbles: true }));
            return wait(function () { var t = box.querySelector('table.MainTable'); return t && t !== oldTable; }, 8000);
          }
        }
      })
      .then(function () {
        var input = box.querySelector('.ListControlSearch input');
        if (!input) return;
        input.value = find;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', keyCode: 13, bubbles: true }));
        // after RR has redrawn; offset clears the sticky navbar + event menu
        setTimeout(function () {
          window.scrollTo({ top: box.getBoundingClientRect().top + window.scrollY - 130, behavior: 'smooth' });
        }, 500);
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
  // ------------------------------------------------------------------
  // Participant pop-up (lap events etc.). RR adds it to <body> as
  // .Popup-Overlay > … > .RRParticipantView. We remember the row that was
  // clicked so the pop-up can show who it is, and mark the fastest lap.
  // ------------------------------------------------------------------
  var lastRunner = null, clickId = 0;
  document.addEventListener('click', function (e) {
    var tr = e.target.closest && e.target.closest('.rr-box table.MainTable tr.Hover');
    if (!tr) return;
    var table = tr.closest('table');
    var heads = table.tHead ? Array.prototype.map.call(table.tHead.querySelectorAll('th'), function (th) { return th.textContent.trim(); }) : [];
    var info = [];
    Array.prototype.forEach.call(tr.children, function (td, i) {
      var label = heads[i], value = td.textContent.trim();
      if (label && value && value !== '-') info.push({ label: label, value: value });
    });
    lastRunner = info;
    clickId++;
  }, true);

  var TIME = /^(\d+:)?\d{1,2}:\d{2}(\.\d+)?$/;
  function seconds(t) {
    return t.split(':').reduce(function (acc, part) { return acc * 60 + parseFloat(part); }, 0);
  }

  function enhancePopup(view) {
    var details = view.querySelector('.Details');
    // 1. Runner summary at the top
    var old = view.querySelector('.ardor-runner');
    if (old && old.dataset.click !== String(clickId)) { old.remove(); old = null; }
    if (details && lastRunner && !old) {
      var name = lastRunner.filter(function (x) { return /name/i.test(x.label); })[0];
      var box = document.createElement('div');
      box.className = 'ardor-runner';
      box.dataset.click = String(clickId);
      var h = document.createElement('h2');
      h.textContent = name ? name.value : 'Result details';
      box.appendChild(h);
      var dl = document.createElement('dl');
      lastRunner.forEach(function (x) {
        if (x === name) return;
        var item = document.createElement('div');
        var dt = document.createElement('dt'); dt.textContent = x.label;
        var dd = document.createElement('dd'); dd.textContent = x.value.replace(/\.$/, '');
        item.append(dt, dd);
        dl.appendChild(item);
      });
      box.appendChild(dl);
      details.prepend(box);
    }
    // 2. Fastest lap in any table with a "Lap Time" column
    view.querySelectorAll('.RRResults table').forEach(function (table) {
      if (table.dataset.ardorLaps) return;
      var ths = table.querySelectorAll('th');
      var col = -1;
      ths.forEach(function (th, i) { if (col < 0 && /lap\s*time/i.test(th.textContent)) col = i; });
      if (col < 0) return;
      var best = null, bestS = Infinity, count = 0;
      table.querySelectorAll('tbody tr, tr.Hover').forEach(function (tr) {
        var td = tr.children[col];
        var t = td && td.textContent.trim();
        if (!t || !TIME.test(t)) return;
        count++;
        var s = seconds(t);
        if (s > 0 && s < bestS) { bestS = s; best = tr; }
      });
      if (best && count > 2) {
        best.classList.add('ardor-fastest');
        best.children[col].insertAdjacentHTML('beforeend', ' <span class="ardor-fastest__tag">Fastest</span>');
      }
      table.dataset.ardorLaps = '1';
    });
  }

  var popupPending = false;
  new MutationObserver(function () {
    if (popupPending) return;
    popupPending = true;
    requestAnimationFrame(function () {
      popupPending = false;
      document.querySelectorAll('.Popup-Overlay .RRParticipantView').forEach(enhancePopup);
    });
  }).observe(document.body, { childList: true, subtree: true });

  window.ArdorRR = { init: init };
  init(document.querySelectorAll('[data-rr-event]'));
})();
