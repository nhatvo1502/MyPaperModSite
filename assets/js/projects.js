// Live filter for the Projects page: search box + technology tags.
// Tags combine: a project must use every selected tag.
// State is kept in the URL (?q=…&tag=A,B) so a filtered view can be shared.
(function () {
  var input = document.getElementById('project-q');
  var cards = Array.prototype.slice.call(document.querySelectorAll('.project-card'));
  var tagButtons = Array.prototype.slice.call(document.querySelectorAll('.tag-filter .tag'));
  var count = document.getElementById('project-count');
  var empty = document.getElementById('project-empty');
  if (!input || !cards.length) return;

  var params = new URLSearchParams(location.search);
  var tags = (params.get('tag') || '').split(',').filter(Boolean);
  input.value = params.get('q') || '';

  function apply() {
    var terms = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    var shown = 0;
    cards.forEach(function (card) {
      var text = card.dataset.search;
      var ok = tags.every(function (t) { return card.dataset.stack.indexOf('|' + t + '|') !== -1; }) &&
        terms.every(function (t) { return text.indexOf(t) !== -1; });
      card.hidden = !ok;
      if (ok) shown++;
    });
    tagButtons.forEach(function (b) {
      var on = b.dataset.tag ? tags.indexOf(b.dataset.tag) !== -1 : tags.length === 0;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on);
    });
    count.textContent = shown === cards.length
      ? cards.length + ' projects'
      : shown + ' of ' + cards.length + ' projects' + (tags.length ? ' using ' + tags.join(' + ') : '');
    empty.hidden = shown !== 0;

    var p = new URLSearchParams();
    if (input.value.trim()) p.set('q', input.value.trim());
    if (tags.length) p.set('tag', tags.join(','));
    var qs = p.toString().replace(/%2C/g, ',');
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
  }

  input.addEventListener('input', apply);
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-tag]');
    if (!b) return;
    var t = b.dataset.tag, i = tags.indexOf(t);
    if (!t) tags = [];                 // "All" clears the filter
    else if (i === -1) tags.push(t);   // add
    else tags.splice(i, 1);            // click again to remove
    apply();
    if (b.closest('.project-card')) window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  document.getElementById('project-reset').addEventListener('click', function () {
    input.value = ''; tags = []; apply(); input.focus();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === '/' && document.activeElement !== input && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) {
      e.preventDefault(); input.focus();
    } else if (e.key === 'Escape' && document.activeElement === input) {
      input.value = ''; apply();
    }
  });
  apply();
})();
