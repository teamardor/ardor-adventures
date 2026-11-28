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
      var rrp = new window.RRPublish(box, Number(box.dataset.rrEvent), box.dataset.rrView || 'results');
      rrp.ShowTimerLogo = false;
      rrp.ShowInfoText = false;
    });
  }
  window.ArdorRR = { init: init };
  init(document.querySelectorAll('[data-rr-event]'));
})();
