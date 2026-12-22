async function pedir(ruta, datos) {
  let r;
  try {
    r = await fetch(`/api/${ruta}`, datos && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(datos) });
  } catch {
    throw new Error("No hay conexión. Revisa tu internet e inténtalo de nuevo.");
  }
  const cuerpo = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(cuerpo.error || "Algo falló. Inténtalo de nuevo.");
  return cuerpo;
}

export const api = {
  tienda: () => pedir("tienda"),
  crear: (pedido) => pedir("pedidos", pedido),
  ver: (token) => pedir(`pedidos/${token}`),
  pagar: (token) => pedir(`pedidos/${token}/pagar`, {}),
};
export const puedeImprimir = true;
