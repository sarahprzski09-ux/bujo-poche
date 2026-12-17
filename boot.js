// Dès l'ouverture, avant le premier affichage : le fond du style choisi (pas d'éclair crème).
(function () {
  var BG = { nuit: "#15131f", velours: "#14201c", neon: "#100f1c", carnet: "#f8eedf" };
  var st = "nuit";
  try {
    var look = JSON.parse(localStorage.getItem("bujo-poche-look") || "{}");
    if (look && typeof look.style === "string") st = look.style || "carnet";
  } catch (e) {
    /* rien de gardé : Nuit douce */
  }
  var html = document.documentElement;
  html.setAttribute("data-style", st);
  if (st !== "carnet") html.classList.add("styled");
  var m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute("content", BG[st] || BG.nuit);
})();

// Bujo a son appli Android : Chrome ne propose plus d'installer la version web.
window.addEventListener("beforeinstallprompt", function (e) {
  e.preventDefault();
});
