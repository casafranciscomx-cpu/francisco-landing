# Casa Francisco

Página y tienda de casafrancisco.com.mx. Cloudflare Pages publica sola la rama `main`.

- `public/`: la página. `index.html` trae el diseño, el catálogo, la nota (carrito) y el ticket. `panel.html` es el panel de pedidos (`/panel`).
- `public/config.js`: precio, envío, máximo por pedido y WhatsApp. Lo usan la página y el servidor.
- `public/aromas.js`: aromas que acepta el servidor. Si cambia el catálogo de `index.html`, cambiarlo aquí también.
- `src/index.js`: pedidos, Mercado Pago (Checkout Pro, API de Orders) y panel. Entra por `functions/api/`.
- Avisos al celular: `public/panel-avisos.js` y el final de `src/index.js`. Su llave se crea sola en la base (`ajustes`).
- `demo/api.js`: sustituye a `public/api.js` para hacer una muestra sin servidor.

## Cloudflare

La base D1 `casa-francisco` está enlazada como `DB` en `wrangler.jsonc`; las tablas se crean solas.

Secretos (Configuración, Variables y secretos, Producción). Nunca en este repositorio, que es público:

| Nombre | Para qué |
| --- | --- |
| `MP_ACCESS_TOKEN` | Cobrar con Mercado Pago |
| `MP_WEBHOOK_SECRET` | Comprobar los avisos de pago |
| `PANEL_CLAVE` | Entrar a `/panel` (16 caracteres o más) |
| `DEPOSITO_CLABE`, `DEPOSITO_BANCO`, `DEPOSITO_BENEFICIARIO`, `DEPOSITO_TARJETA` | Opcionales. Con la CLABE aparece el pago por transferencia |

Un secreto nuevo se aplica en la siguiente publicación. Sin base o sin claves, el pedido sale por WhatsApp.

Aviso de Mercado Pago: evento "Order (Mercado Pago)" a `https://casafrancisco.com.mx/api/mercadopago`.

## Probar

`npm install` y `npm test` (servidor local con Mercado Pago simulado).
