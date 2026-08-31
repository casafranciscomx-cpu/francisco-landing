// =====================================================================
// FRANCISCO — conecta los datos de config.js con los botones del HTML.
// No necesitas editar este archivo para cambiar links: usa config.js
// =====================================================================

document.addEventListener("DOMContentLoaded", function () {
  var cfg = window.FRANCISCO_CONFIG || {};

  // Muestra el botón solo si hay una URL puesta en config.js;
  // si está vacío ("") el botón se queda oculto, sin links muertos.
  function setLink(id, url) {
    var el = document.getElementById(id);
    if (el && url) {
      el.href = url;
      el.hidden = false;
    }
  }

  // WhatsApp: arma el link wa.me con número + mensaje opcional
  if (cfg.whatsapp) {
    var texto = cfg.whatsappMensaje
      ? "?text=" + encodeURIComponent(cfg.whatsappMensaje)
      : "";
    setLink("btn-whatsapp", "https://wa.me/" + cfg.whatsapp + texto);
  }

  setLink("btn-instagram", cfg.instagram);
  setLink("btn-tiktok", cfg.tiktok);
  setLink("btn-facebook", cfg.facebook);
  setLink("btn-sitio", cfg.sitioOficial);
});
