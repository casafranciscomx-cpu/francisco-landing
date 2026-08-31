# Francisco — Perfume · Landing page

Página ultra sencilla (HTML + CSS + JS puro, sin frameworks, sin build,
sin base de datos) pensada para que un QR en la botella lleve aquí.

## Archivos

```
francisco-landing/
├── index.html     → estructura de la página (normalmente no la tocas)
├── style.css      → diseño visual (normalmente no la tocas)
├── config.js      → ⭐ AQUÍ editas tu WhatsApp y tus redes sociales
├── app.js         → conecta config.js con los botones (no lo tocas)
├── assets/
│   └── logo.png    → tu logo oficial
└── README.md
```

## Para cambiar tu WhatsApp o tus redes

Abre `config.js`, cambia los valores entre comillas, guarda. Nada más.
No necesitas tocar ningún otro archivo.

## Ver la página en tu computadora

No necesitas instalar nada. Dos opciones:

1. Doble clic en `index.html` y se abre en tu navegador.
2. O, si tienes Python instalado, desde esta carpeta:
   ```
   python3 -m http.server 8000
   ```
   y abres `http://localhost:8000` en tu navegador.

## Publicar gratis en Cloudflare Pages

Ver instrucciones paso a paso en la conversación con Claude, o en la
documentación de Cloudflare Pages: https://developers.cloudflare.com/pages/

Resumen rápido:
1. Sube esta carpeta a un repositorio de GitHub.
2. En Cloudflare Pages → "Create a project" → conecta el repo.
3. Build command: (vacío) — Output directory: `/`
4. Deploy.
5. Conecta tu dominio propio en Custom domains.
6. Activa Cloudflare Web Analytics (gratis) en el dashboard del proyecto.
