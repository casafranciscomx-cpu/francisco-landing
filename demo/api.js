// Muestra: mismas pantallas, sin servidor. Nada se cobra y nada sale de este navegador.
import { AROMAS } from "./aromas.js";
import { CONFIG, enUnaLinea } from "./config.js";
const nombre = (n) => AROMAS.find((a) => a.n === n).nombre;
const leer = () => { try { return JSON.parse(localStorage.getItem("demo")) ?? []; } catch { return []; } };
let pedidos = leer();
const guardar = () => { try { localStorage.setItem("demo", JSON.stringify(pedidos)); } catch { /* sin memoria */ } };
const deposito = { banco: "tu banco", beneficiario: "Tu nombre", clabe: "000000000000000000", tarjeta: "" };

const aviso = document.createElement("p");
aviso.textContent = "Muestra: no se cobra nada y los pedidos no llegan a nadie.";
aviso.style.cssText = "position:fixed;z-index:9;left:0;right:0;bottom:0;margin:0;padding:4px 12px;background:#17140f;color:#f4f0e7;font-size:13px;text-align:center";
document.body.prepend(aviso);

function mercadoPago(p) {
  return new Promise((listo) => {
    const d = document.createElement("dialog");
    d.innerHTML = `<h2>Aquí se abre Mercado Pago</h2><p>En la tienda real tu cliente paga $${p.total.toLocaleString("es-MX")} en la página segura de Mercado Pago y regresa a su ticket.</p>
      <button type="button" style="width:100%;min-height:52px;font:inherit;background:#232a3a;color:#fff;border:0" id="demo-si">Simular pago aprobado</button>
      <button type="button" style="width:100%;min-height:52px;font:inherit;background:none;border:1px solid;margin-top:10px" id="demo-no">Volver sin pagar</button>`;
    d.style.cssText="border:0;padding:26px;max-width:420px;font:inherit";document.body.append(d);
    d.addEventListener("close", () => { if (d.returnValue === "si") { p.estado = "pagado"; guardar(); } d.remove(); listo(); });
    d.querySelector("#demo-si").onclick = () => d.close("si");
    d.querySelector("#demo-no").onclick = () => d.close("no");
    d.showModal();
  });
}

const buscar = (token) => {
  const p = pedidos.find((x) => x.token === token);
  if (!p) throw new Error("No encontramos ese pedido");
  return p;
};

export const puedeImprimir = false;
export const api = {
  async tienda() {
    return {
      precio: 299, presentacion: "35 ml", maxPorPedido: 20, whatsapp: CONFIG.whatsapp, agotados: [],
      pagos: { mercadopago: true, deposito: true },
      entrega: { domicilio: { activo: true, costo: 149, gratisDesde: 8, detalle: "A todo México. Gratis desde 8 perfumes." } },
    };
  },
  async crear(d) {
    const items = d.items.map(({ n, c }) => ({ n, c, nombre: nombre(n), precio: 299 }));
    const envio = items.reduce((s, i) => s + i.c, 0) >= 8 ? 0 : 149;
    const p = {
      ...d, direccion: enUnaLinea(d.domicilio), items, token: String(Date.now()), folio: `F-${1001 + pedidos.length}`, creado: new Date().toISOString(),
      envio, total: envio + items.reduce((s, i) => s + i.c * i.precio, 0), estado: "pendiente",
      deposito: d.pago === "deposito" ? deposito : null,
    };
    pedidos.push(p);
    guardar();
    if (d.pago === "mercadopago") await mercadoPago(p);
    return { token: p.token, url: null };
  },
  async ver(token) { return buscar(token); },
  async pagar(token) { await mercadoPago(buscar(token)); return { url: null }; },
};
