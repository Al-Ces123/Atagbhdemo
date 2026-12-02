// If the page's code can't load (offline, or the file was opened by double-clicking it), say so.
// Usage: <script src="js/fallback.js" data-ready="TAGBH_ADMIN_READY"></script>
(function () {
  var me = document.currentScript;
  var flag = me && me.dataset.ready;
  var wait = Number(me && me.dataset.wait) || 8000;
  setTimeout(function () {
    if (!flag || window[flag]) return;
    var box = document.getElementById('loadingBox');
    if (!box) return;
    var p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'This page could not be loaded. Please check your internet connection and open the page through your website or a local server.';
    box.replaceChildren(p);
  }, wait);

  // The Google logo on Log in and Sign up is optional
  document.querySelectorAll('img.g-logo').forEach(function (img) {
    if (img.complete && !img.naturalWidth) img.remove();
    else img.addEventListener('error', function () { img.remove(); });
  });
})();
