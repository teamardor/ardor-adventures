// Contact form: posts to the contact function on AWS (address in data-api), which emails the Ardor inbox.
// ?topic=photos&event=turkey-trot pre-selects the topic and event (used by links around the site).
(function () {
  'use strict';
  var form = document.querySelector('[data-contact-form]');
  if (!form) return;
  var status = form.querySelector('.form-status');
  var started = Date.now();
  var qs = new URLSearchParams(location.search);
  var setIf = function (name, v) { var f = form.elements[name]; if (f && v && Array.prototype.some.call(f.options, function (o) { return o.value === v; })) f.value = v; };
  setIf('topic', qs.get('topic'));
  setIf('event', qs.get('event'));
  var sync = function () { form.querySelector('.contact-event').hidden = ['race', 'registration', 'volunteer', 'photos', 'results'].indexOf(form.elements.topic.value) === -1; };
  form.elements.topic.addEventListener('change', sync); sync();

  function say(msg, kind) { status.textContent = msg; status.className = 'form-status' + (kind ? ' is-' + kind : ''); }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!form.checkValidity()) { form.classList.add('was-validated'); say('Please fill in the highlighted fields.', 'error'); return; }
    var api = form.dataset.api;
    if (!api) { say('The contact form is not connected yet.', 'error'); return; }
    var btn = form.querySelector('[type=submit]');
    btn.disabled = true; say('Sending…');
    var ev = form.elements.event;
    var body = {
      name: form.elements.name.value, email: form.elements.email.value, topic: form.elements.topic.value,
      event: ev && !form.querySelector('.contact-event').hidden && ev.value ? ev.options[ev.selectedIndex].text : '',
      message: form.elements.message.value, website: form.elements.website.value, started: started,
    };
    fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.error || 'failed'); return d; }); })
      .then(function () {
        form.hidden = true;
        if (window.aaTrack) window.aaTrack('generate_lead', { topic: body.topic, event_name: body.event || '' });
        var done = document.querySelector('.contact-done');
        done.hidden = false; done.focus();
      })
      .catch(function (err) { btn.disabled = false; say(err.message && err.message !== 'failed' ? err.message : 'Your message could not be sent. Please try again in a few minutes.', 'error'); });
  });
})();
