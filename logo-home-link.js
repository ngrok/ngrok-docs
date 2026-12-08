/**
 * Split the navbar logo into two links: the "n" mark goes to ngrok.com and
 * the "docs" wordmark keeps Mintlify's logo link (logo.href in docs.json).
 *
 * Mintlify's logo takes a single href, so this adds an ngrok.com link before
 * the logo link, and style.css places it over the "n" mark. Mintlify can
 * re-render the navbar, so add the link again whenever it goes missing.
 */
(function () {
  'use strict';

  var CLASS_NAME = 'ngrok-logo-home';
  var scheduled = false;

  function addHomeLink() {
    scheduled = false;
    var logoLink = document.querySelector('#navbar a:has(> .nav-logo)');
    if (!logoLink) return;

    var previous = logoLink.previousElementSibling;
    if (previous && previous.classList.contains(CLASS_NAME)) return;

    var homeLink = document.createElement('a');
    homeLink.className = CLASS_NAME;
    homeLink.href = 'https://ngrok.com';
    homeLink.setAttribute('aria-label', 'ngrok home page');
    logoLink.before(homeLink);
  }

  function scheduleAddHomeLink() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(addHomeLink);
  }

  addHomeLink();
  new MutationObserver(scheduleAddHomeLink).observe(document.body, {
    childList: true,
    subtree: true,
  });
})();
