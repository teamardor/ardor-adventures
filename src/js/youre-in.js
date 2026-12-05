// "You're in" page: an .ics file for Apple / Outlook calendars, and a share button.
(function () {
  'use strict';
  var ics = document.querySelector('[data-ics]');
  if (ics) ics.addEventListener('click', function () {
    var a = function (k) { return ics.getAttribute('data-' + k) || ''; };
    var esc = function (s) { return s.replace(/\\/g, '\\\\').replace(/[,;]/g, '\\$&').replace(/\n/g, '\\n'); };
    var now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    var text = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ardor Adventures//Race//EN', 'BEGIN:VEVENT',
      'UID:' + a('file').replace('.ics', '') + '-' + a('from') + '@ardoradventures.com', 'DTSTAMP:' + now,
      'DTSTART:' + a('from'), 'DTEND:' + a('to'), 'SUMMARY:' + esc(a('title')), 'LOCATION:' + esc(a('where')), 'DESCRIPTION:' + esc(a('details')),
      'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(a('title')) + ' is tomorrow', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    var link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/calendar' }));
    link.download = a('file');
    document.body.append(link); link.click(); link.remove();
  });

  var share = document.querySelector('[data-yi-share]');
  if (share) share.addEventListener('click', function () {
    var url = share.getAttribute('data-url');
    var text = "I'm running the " + share.getAttribute('data-name') + ' on ' + share.getAttribute('data-date') + '. Come with me!';
    if (navigator.share) { navigator.share({ title: share.getAttribute('data-name'), text: text, url: url }).catch(function () {}); return; }
    (navigator.clipboard ? navigator.clipboard.writeText(text + ' ' + url) : Promise.reject()).then(function () {
      share.textContent = 'Link copied'; setTimeout(function () { share.textContent = 'Tell your friends'; }, 1800);
    }).catch(function () { window.prompt('Copy this link:', url); });
  });
})();
