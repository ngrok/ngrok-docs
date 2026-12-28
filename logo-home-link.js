/**
 * Split the logo in the navbar and the mobile menu into two links: the "n"
 * mark goes to ngrok.com and the "docs" wordmark keeps Mintlify's logo link
 * (logo.href in docs.json).
 *
 * Mintlify's logo takes a single href, so this adds an ngrok.com link before
 * each logo link, and style.css places it over the "n" mark. Mintlify
 * re-renders the navbar and mounts the mobile menu only when it opens, so add
 * the link again whenever it goes missing.
 */
(function () {
  'use strict';

  var CLASS_NAME = 'ngrok-logo-home';
  var scheduled = false;

  function addHomeLinks() {
    scheduled = false;
    var logoLinks = document.querySelectorAll(
      ':is(#navbar, #mobile-nav) a:has(> .nav-logo)'
    );
    logoLinks.forEach(function (logoLink) {
      var previous = logoLink.previousElementSibling;
      if (previous && previous.classList.contains(CLASS_NAME)) return;

      var homeLink = document.createElement('a');
      homeLink.className = CLASS_NAME;
      homeLink.href = 'https://ngrok.com';
      homeLink.setAttribute('aria-label', 'ngrok home page');
      logoLink.before(homeLink);
    });
  }

  function scheduleAddHomeLinks() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(addHomeLinks);
  }

  addHomeLinks();
  new MutationObserver(scheduleAddHomeLinks).observe(document.body, {
    childList: true,
    subtree: true,
  });
})();
