// Printable course sheets and crew maps: print buttons and the Plan A / Plan B switch on the crew page.
(function () {
  'use strict';
  var body = document.body, blocks = document.querySelectorAll('[data-plan-block]');
  function showPlan(p) {
    [].forEach.call(blocks, function (b) { b.hidden = b.dataset.planBlock !== p; });
    [].forEach.call(document.querySelectorAll('[data-plan]'), function (b) { b.setAttribute('aria-pressed', String(b.dataset.plan === p)); });
  }
  function fromHash(scroll) { // #b-road-aid opens Plan B at that card; #b opens Plan B
    var id = location.hash.slice(1), m = /^(?:site-)?([ab])(?:-|$)/.exec(id);
    if (m) showPlan(m[1]);
    var t = id && document.getElementById(id); if (t && scroll) t.scrollIntoView();
    return !!m;
  }
  if (blocks.length) {
    if (!fromHash(true)) { var cur = [].filter.call(document.querySelectorAll('[data-plan]'), function (b) { return /✓/.test(b.textContent); })[0]; showPlan(cur ? cur.dataset.plan : 'a'); }
    window.addEventListener('hashchange', function () { fromHash(true); });
  }
  document.addEventListener('click', function (e) {
    var plan = e.target.closest('[data-plan]'), print = e.target.closest('[data-print]');
    if (plan) { showPlan(plan.dataset.plan); history.replaceState(null, '', '#' + plan.dataset.plan); }
    if (!print) return;
    var what = print.dataset.print, card = what === 'one' && print.closest('.pp-card');
    if (what) body.dataset.printing = what;
    if (card) card.classList.add('is-printing');
    window.print();
    delete body.dataset.printing; if (card) card.classList.remove('is-printing');
  });
})();
