// Post-race survey: posts anonymous answers to the survey function on AWS (address in data-api).
// Open from data-opens to data-closes (Oregon dates). On staging and 127.0.0.1 it is always open and every
// answer is stored as a test, so the results report leaves it out. Analytics sees only that a survey was
// started or sent, for which event: never the answers.
(function () {
  'use strict';
  var box = document.querySelector('[data-survey]');
  if (!box) return;
  var form = box.querySelector('.survey-form');
  var status = form.querySelector('.form-status');
  var id = box.dataset.survey, slug = box.dataset.slug;
  var test = !/^(www\.)?ardoradventures\.com$/.test(location.hostname);
  var today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
  var key = 'aa-survey-' + id;
  var done = false;
  try { done = localStorage.getItem(key) === 'sent'; } catch (e) { /* private mode */ }

  function show(state) {
    box.querySelectorAll('[data-state]').forEach(function (el) { el.hidden = el.getAttribute('data-state') !== state; });
    var el = box.querySelector('[data-state="' + state + '"]');
    if (state === 'done' && el) el.focus();
  }
  if (test) { box.querySelector('.survey-test').hidden = false; show('open'); }
  else if (done) show('done');
  else if (box.dataset.opens && today < box.dataset.opens) show('before');
  else if (box.dataset.closes && today > box.dataset.closes) show('closed');
  else show('open');

  var started = Date.now(), tracked = false;
  form.addEventListener('change', function () {
    if (tracked) return;
    tracked = true;
    if (window.aaTrack) window.aaTrack('survey_start', { event_slug: slug });
  });
  form.addEventListener('change', function (e) {
    var q = e.target.closest('.survey-q');
    if (q && q.classList.contains('is-missing')) { q.classList.remove('is-missing'); say(''); }
  });

  function say(msg, kind) { status.textContent = msg; status.className = 'form-status mb-0' + (kind ? ' is-' + kind : ''); }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var answers = {}, missing = null;
    form.querySelectorAll('.survey-q[data-q]').forEach(function (q) {
      var name = q.getAttribute('data-q');
      var picked = q.querySelector('input[type=radio]:checked');
      var text = q.querySelector('textarea');
      var v = picked ? picked.value : (text ? text.value.trim() : '');
      if (v !== '') answers[name] = /^\d+$/.test(v) && q.querySelector('.survey-scale') ? Number(v) : v;
      else if (q.hasAttribute('data-required') && !missing) missing = q;
    });
    if (missing) {
      missing.classList.add('is-missing');
      missing.scrollIntoView({ behavior: 'smooth', block: 'center' });
      say('Please answer question 1, then send.', 'error');
      return;
    }
    var email = form.elements.email;
    if (email.value && !email.checkValidity()) { say('That email address doesn\'t look right. Fix it or leave it blank.', 'error'); return; }
    var api = box.dataset.api;
    if (!api) { say('The survey is not connected yet.', 'error'); return; }
    var btn = form.querySelector('[type=submit]');
    btn.disabled = true; say('Sending…');
    var body = { survey: id, answers: answers, email: email.value.trim(), website: form.elements.website.value, started: started };
    fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.error || 'failed'); return d; }); })
      .then(function () {
        try { if (!test) localStorage.setItem(key, 'sent'); } catch (e) { /* private mode */ }
        if (window.aaTrack) window.aaTrack('survey_submit', { event_slug: slug });
        show('done');
        window.scrollTo({ top: box.getBoundingClientRect().top + window.scrollY - 90, behavior: 'smooth' });
      })
      .catch(function (err) {
        btn.disabled = false;
        say(err.message && err.message !== 'failed' ? err.message : 'Your answers could not be sent. Please try again in a few minutes.', 'error');
      });
  });
})();
