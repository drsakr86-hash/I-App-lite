// Runs inside the I-App Lite page. An Android WebView has no window.print() and cannot save blob: files,
// and it has no Web Push. These are handed to the Android side (see WebBridge.java). The web app itself is not changed.
(function () {
  if (window.__iappAndroid || !window.IAppAndroid || window.top !== window) return;
  window.__iappAndroid = true;
  var native = window.IAppAndroid;

  // printDoc() opens an empty window, writes the document into it and calls print() on it.
  var realOpen = window.open;
  window.open = function (url) {
    if (url) return realOpen.apply(window, arguments);
    var html = '';
    return {
      closed: false,
      focus: function () {},
      close: function () {},
      print: function () { native.print(html); },
      document: {
        open: function () { html = ''; },
        write: function (s) { html += s; },
        close: function () {},
        // No live document to wait for: the Android side waits for styles and pictures before printing.
        querySelectorAll: function () { return []; },
        body: null,
        fonts: { load: function () { return Promise.resolve(); }, ready: Promise.resolve() }
      }
    };
  };

  function save(name, blob) {
    var r = new FileReader();
    r.onload = function () {
      var s = String(r.result);
      native.saveFile(name, blob.type || '', s.slice(s.indexOf(',') + 1));
    };
    r.onerror = function () { native.saveFailed(); };
    r.readAsDataURL(blob);
  }

  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
    if (!a || !a.href) return;
    var name = a.getAttribute('download') || 'file';
    if (/^(blob|data):/.test(a.href)) {
      e.preventDefault();
      fetch(a.href).then(function (r) { return r.blob(); })
        .then(function (b) { save(name, b); })
        .catch(function () { native.saveFailed(); });
    } else if (/^https:/.test(a.href)) {
      e.preventDefault();
      native.download(a.href, name);
    }
  }, true);

  // Web Push: the same browser API the inbox's "alerts" button already uses, answered by Android (Push.java).
  var waiting = {};
  window.__iappAnswer = function (what, value) {
    var list = waiting[what] || [];
    waiting[what] = [];
    list.forEach(function (fn) { fn(value); });
  };
  function ask(what, start) {
    return new Promise(function (resolve) {
      (waiting[what] = waiting[what] || []).push(resolve);
      start();
    });
  }

  function current() {
    var s = native.pushSubscription();
    if (!s) return null;
    var data = JSON.parse(s);
    return {
      endpoint: data.endpoint,
      toJSON: function () { return data; },
      unsubscribe: function () { native.pushUnsubscribe(); return Promise.resolve(true); }
    };
  }
  function b64url(bytes) {
    return btoa(String.fromCharCode.apply(null, new Uint8Array(bytes)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  if (window.ServiceWorkerRegistration) {
    var Notice = function () { throw new TypeError('Use the service worker'); };
    Object.defineProperty(Notice, 'permission', { get: function () { return native.notificationPermission(); } });
    Notice.requestPermission = function () {
      return ask('permission', function () { native.requestNotifications(); });
    };
    window.Notification = Notice;
    window.PushManager = window.PushManager || function PushManager() {};
    var manager = {
      getSubscription: function () { return Promise.resolve(current()); },
      subscribe: function (options) {
        return ask('subscribe', function () { native.pushSubscribe(b64url(options.applicationServerKey)); })
          .then(function (answer) {
            var sub = answer === 'ok' ? current() : null;
            if (!sub) throw new Error('google: ' + answer);
            return sub;
          });
      }
    };
    Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
      configurable: true, get: function () { return manager; }
    });
  }
})();
