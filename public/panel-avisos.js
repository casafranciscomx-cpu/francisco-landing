// Muestra los avisos de pedidos aunque el panel esté cerrado.
self.addEventListener("push", (ev) => ev.waitUntil((async () => {
  let a = {};
  try { const r = await fetch("/api/panel/aviso"); if (r.ok) a = await r.json(); } catch { /* sin conexión */ }
  await self.registration.showNotification(a.titulo || "Pedido nuevo", { body: a.texto || "Ábrelo para ver qué pidieron.", icon: "/img/icono.png" });
})()));
self.addEventListener("notificationclick", (ev) => {
  ev.notification.close();
  ev.waitUntil((async () => {
    const [v] = await clients.matchAll({ type: "window" });
    if (v) return v.focus();
    return clients.openWindow("/panel");
  })());
});
