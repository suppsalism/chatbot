/* global window, document, console */
// Shared by every example page. A classic script, not a module, so the CDN
// page can use it from its inline config before any bundle has loaded.
//
//   log('send', 'hello')   → "12:00:01  send      hello" in the page's #log
//
// Every page logs its callbacks here instead of the console, so you can watch
// the lifecycle without opening devtools.
(function () {
  function out() {
    return document.querySelector('#log');
  }

  window.log = function log(event, detail) {
    const line = `${new Date().toLocaleTimeString()}  ${String(event).padEnd(9)} ${detail ?? ''}\n`;
    const target = out();
    if (!target) {
      console.log(line.trim());
      return;
    }
    target.textContent += line;
    target.scrollTop = target.scrollHeight;
  };

  document.addEventListener('click', (event) => {
    if (event.target.closest('#clear-log') && out()) out().textContent = '';
  });
})();
