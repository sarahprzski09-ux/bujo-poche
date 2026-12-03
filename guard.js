// Filet de sécurité : si Bujo ne s'affiche pas (fichier d'une ancienne version, navigateur trop ancien…),
// on montre l'erreur et un bouton pour repartir d'une version propre, au lieu d'une page vide.
(function () {
  var errors = [];
  window.addEventListener("error", function (e) {
    errors.push(String((e && (e.message || (e.error && e.error.message))) || "erreur"));
  });
  window.addEventListener("unhandledrejection", function (e) {
    errors.push(String((e && e.reason && (e.reason.message || e.reason)) || "erreur"));
  });
  setTimeout(function () {
    var app = document.getElementById("app");
    if (!app || app.innerHTML.replace(/\s/g, "")) return;
    app.innerHTML =
      '<div style="padding:60px 22px;font:16px/1.45 system-ui,sans-serif;color:#6b1d2a">' +
      '<h1 style="font-family:Georgia,serif;font-weight:400;color:#e2482f;margin:0 0 10px">Bujo ne démarre pas</h1>' +
      "<p>Vos données ne sont pas touchées : elles sont chiffrées sur ce téléphone et sur l’ordinateur.</p>" +
      '<p style="font-size:13px;opacity:.75;word-break:break-word">Détail (à m’envoyer) : ' +
      (errors.join(" · ").replace(/</g, "&lt;") || "aucune erreur visible") +
      "</p>" +
      '<button id="bujo-fix" style="width:100%;margin-top:14px;padding:14px;border:0;border-radius:999px;background:#e2482f;color:#fff;font:inherit;font-weight:700">Recharger une version propre de l’appli</button></div>';
    document.getElementById("bujo-fix").addEventListener("click", function () {
      var jobs = [];
      if (navigator.serviceWorker) jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); }));
      if (window.caches) jobs.push(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); }));
      Promise.all(jobs).then(
        function () { location.reload(); },
        function () { location.reload(); }
      );
    });
  }, 7000);
})();
