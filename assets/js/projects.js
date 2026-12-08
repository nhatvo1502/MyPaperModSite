// Live filter for the Projects page: search box + technology tags.
// State is kept in the URL (?q=…&tag=…) so a filtered view can be shared.
(function () {
  var input = document.getElementById('project-q');
  var cards = Array.prototype.slice.call(document.querySelectorAll('.project-card'));
  var tagButtons = Array.prototype.slice.call(document.querySelectorAll('.tag-filter .tag'));
  var count = document.getElementById('project-count');
  var empty = document.getElementById('project-empty');
  if (!input || !cards.length) return;

  var params = new URLSearchParams(location.search);
  var tag = params.get('tag') || '';
  input.value = params.get('q') || '';

  function apply() {
    var terms = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    var shown = 0;
    cards.forEach(function (card) {
      var text = card.dataset.search;
      var ok = (!tag || card.dataset.stack.indexOf('|' + tag + '|') !== -1) &&
        terms.every(function (t) { return text.indexOf(t) !== -1; });
      card.hidden = !ok;
      if (ok) shown++;
    });
    tagButtons.forEach(function (b) {
      var on = b.dataset.tag === tag;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on);
    });
    count.textContent = shown === cards.length
      ? cards.length + ' projects'
      : shown + ' of ' + cards.length + ' projects' + (tag ? ' using ' + tag : '');
    empty.hidden = shown !== 0;

    var p = new URLSearchParams();
    if (input.value.trim()) p.set('q', input.value.trim());
    if (tag) p.set('tag', tag);
    var qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
  }

  input.addEventListener('input', apply);
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-tag]');
    if (!b) return;
    tag = (b.dataset.tag === tag && b.dataset.tag) ? '' : b.dataset.tag;
    apply();
    if (b.closest('.project-card')) window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  document.getElementById('project-reset').addEventListener('click', function () {
    input.value = ''; tag = ''; apply(); input.focus();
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
