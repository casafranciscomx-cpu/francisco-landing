import { AROMAS } from "./aromas.js";

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pesos = (n) => `$${n.toLocaleString("es-MX")}`;
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const fecha = (x) => new Date(x).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const ESTADO = { pendiente: "Sin pagar", pagado: "Pagado, por enviar", enviado: "Enviado", entregado: "Entregado", cancelado: "Cancelado", reembolsado: "Reembolsado" };
const FILTROS = {
  enviar: ["Por enviar", (p) => p.estado === "pagado", "No tienes pedidos por enviar."],
  enviados: ["Enviados", (p) => ["enviado", "entregado"].includes(p.estado), "Todavía no envías ningún pedido."],
  pendientes: ["Sin pagar", (p) => p.estado === "pendiente", "Nadie ha dejado un pedido sin pagar."],
  todos: ["Todos", () => true, "Todavía no hay pedidos."],
};
const PERIODOS = { hoy: "Hoy", semana: "7 días", mes: "Este mes", todo: "Todo" };
let datos = null, filtro = "enviar", periodo = "hoy";

async function pedir(ruta, cuerpo) {
  let r;
  try {
    r = await fetch(`/api/panel/${ruta}`, cuerpo && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) });
  } catch { throw new Error("No hay conexión. Inténtalo de nuevo."); }
  const c = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(c.error || "Algo falló. Inténtalo de nuevo."), { status: r.status });
  return c;
}

async function intentar(accion) {
  $("error").textContent = "";
  try { await accion(); } catch (e) {
    if (e.status === 401 && datos) mostrarEntrada();
    $("error").textContent = e.message;
  }
}

function mostrarEntrada() { datos = null; $("panel").hidden = true; $("entrar").hidden = false; }

async function cargar() {
  datos = await pedir("pedidos");
  $("entrar").hidden = true;
  $("panel").hidden = false;
  pintarPedidos();
  pintarVentas();
}

function pintarPedidos() {
  $("filtros").innerHTML = Object.entries(FILTROS).map(([k, [t, va]]) => `<button type="button" data-filtro="${k}" aria-pressed="${k === filtro}">${t} ${datos.pedidos.filter(va).length}</button>`).join("");
  const [, va, vacio] = FILTROS[filtro];
  $("lista").innerHTML = datos.pedidos.filter(va).map(tarjeta).join("") || `<p class="vacio">${vacio}</p>`;
}

function mensaje(p) {
  if (p.estado === "enviado") return `Hola ${p.nombre}, tu pedido ${p.folio} de Francisco ya va en camino.${p.guia ? ` Tu número de guía es ${p.guia}.` : ""}`;
  if (p.estado === "pendiente") return `Hola ${p.nombre}, te escribo de Casa Francisco por tu pedido ${p.folio}.`;
  return `Hola ${p.nombre}, recibimos tu pedido ${p.folio} de Francisco. Gracias por tu compra.`;
}

function acciones(p) {
  const boton = (estado, texto, clase = "") => `<button type="button" class="${clase}" data-id="${p.id}" data-estado="${estado}">${texto}</button>`;
  const wa = `<a href="https://wa.me/52${p.telefono}?text=${encodeURIComponent(mensaje(p))}" target="_blank" rel="noopener">WhatsApp</a>`;
  const ticket = `<a href="/?ticket=${p.token}" target="_blank" rel="noopener">Ver ticket</a>`;
  if (p.estado === "pendiente") return boton("pagado", "Ya me pagaron", "p todo") + wa + boton("cancelado", "Cancelar");
  if (p.estado === "pagado") return `<input class="todo" id="guia-${p.id}" aria-label="Número de guía de ${p.folio}" placeholder="Número de guía (opcional)" maxlength="60" autocomplete="off">${boton("enviado", "Marcar enviado", "p todo")}<button type="button" data-copiar="${p.id}">Copiar dirección</button>${wa}`;
  if (p.estado === "enviado") return boton("entregado", "Marcar entregado", "p todo") + wa + boton("pagado", "Aún no lo envío");
  if (p.estado === "cancelado") return ticket + boton("pendiente", "Reabrir");
  return ticket + wa;
}

const tarjeta = (p) => `<article class="pedido">
  <header><b>${p.folio}</b><b>${pesos(p.total)}</b></header>
  <p><span class="estado ${p.estado}">${ESTADO[p.estado]}</span> <small>${fecha(p.creado)}, ${p.pago === "deposito" ? "depósito" : "Mercado Pago"}</small></p>
  <ul>${p.items.map((i) => `<li><b>${i.c} ×</b><b>Nº ${i.n}</b><span>${esc(i.nombre)}</span></li>`).join("")}</ul>
  <p><b>${esc(p.nombre)}</b>, ${p.telefono}</p>
  <p>${esc(p.direccion || "Entrega en persona")}</p>
  ${p.guia ? `<p>Guía: <b>${esc(p.guia)}</b></p>` : ""}
  <div class="acciones">${acciones(p)}</div></article>`;

function pintarVentas() {
  const v = datos.ventas[periodo];
  $("periodos").innerHTML = Object.entries(PERIODOS).map(([k, t]) => `<button type="button" data-periodo="${k}" aria-pressed="${k === periodo}">${t}</button>`).join("");
  $("resumen").innerHTML = `<div class="cifras"><div><span class="cifra">${pesos(v.dinero)}</span>cobrado${v.envios ? `, incluye ${pesos(v.envios)} de envíos` : ""}</div>
    <div><span class="cifra">${v.frascos}</span>${v.frascos === 1 ? "frasco vendido" : "frascos vendidos"}</div><div><span class="cifra">${v.pedidos}</span>${v.pedidos === 1 ? "pedido pagado" : "pedidos pagados"}</div></div>
    ${v.aromas.length ? `<h2>Los que más se venden</h2><ol class="top">${v.aromas.map((a) => `<li><b>Nº ${a.n}</b><span>${esc(a.nombre)}</span><span>${plural(a.c, "frasco", "frascos")}</span></li>`).join("")}</ol>` : '<p class="vacio">Sin ventas pagadas en este periodo.</p>'}`;
}

function pintarAromas() {
  const fuera = new Set(datos.agotados);
  $("tachas").innerHTML = AROMAS.map((a) => `<label class="tacha"><input type="checkbox" value="${a.n}"${fuera.has(a.n) ? "" : " checked"}>Nº ${a.n}, ${esc(a.nombre)}</label>`).join("");
}

/* ---------- avisos ---------- */
const iphone = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
async function revisarAvisos() {
  const caja = $("avisos");
  if (iphone && !navigator.standalone) {
    caja.innerHTML = "<p><b>Para recibir avisos en tu iPhone</b></p><p>En Safari toca Compartir, luego Agregar a inicio. Abre Pedidos desde ese ícono y activa los avisos ahí.</p>";
    caja.hidden = false;
    return;
  }
  if (!("serviceWorker" in navigator && "PushManager" in window)) return;
  const reg = await navigator.serviceWorker.register("/panel-avisos.js", { scope: "/panel" });
  if (Notification.permission === "granted" && await reg.pushManager.getSubscription()) { caja.hidden = true; return; }
  caja.innerHTML = Notification.permission === "denied"
    ? "<p>Los avisos están bloqueados. Permítelos en los ajustes de notificaciones de este aparato.</p>"
    : '<p>Recibe un aviso en este aparato cuando te paguen un pedido.</p><button type="button" class="boton" id="activar">Activar avisos</button>';
  caja.hidden = false;
}

async function activar() {
  if (await Notification.requestPermission() !== "granted") return revisarAvisos();
  const reg = await navigator.serviceWorker.getRegistration("/panel");
  const { llave } = await pedir("avisos");
  const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: llave });
  try { await pedir("avisos", { destino: s.endpoint }); } catch (e) { await s.unsubscribe(); throw e; }
  await revisarAvisos();
}

/* ---------- botones ---------- */
$("entrar").addEventListener("submit", (ev) => {
  ev.preventDefault();
  intentar(async () => {
    await pedir("entrar", { clave: $("clave").value.trim() });
    $("clave").value = "";
    await cargar();
    revisarAvisos().catch(console.error);
  });
});

$("panel").addEventListener("click", (ev) => {
  const b = ev.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if (d.seccion) {
    for (const x of b.parentElement.children) { x.setAttribute("aria-pressed", x === b); $(x.dataset.seccion).hidden = x !== b; }
    scrollTo(0, 0);
    if (d.seccion === "aromas") pintarAromas();
  } else if (d.filtro) { filtro = d.filtro; pintarPedidos(); }
  else if (d.periodo) { periodo = d.periodo; pintarVentas(); }
  else if (d.copiar) intentar(async () => {
    const p = datos.pedidos.find((x) => x.id === Number(d.copiar));
    await navigator.clipboard.writeText(`${p.nombre}\n${p.direccion}\nTel. ${p.telefono}`);
    b.textContent = "Copiada";
  });
  else if (d.estado) intentar(async () => {
    b.disabled = true;
    try { await pedir(`pedidos/${d.id}`, { estado: d.estado, guia: d.estado === "enviado" ? $(`guia-${d.id}`)?.value : undefined }); } finally { b.disabled = false; }
    await cargar();
  });
  else if (b.id === "activar") intentar(activar);
  else if (b.id === "salir") intentar(async () => { await pedir("salir", {}); mostrarEntrada(); });
  else if (b.id === "todos" || b.id === "ninguno") for (const c of $("tachas").querySelectorAll("input")) c.checked = b.id === "todos";
  else if (b.id === "guardar") intentar(async () => {
    const numeros = [...$("tachas").querySelectorAll("input:not(:checked)")].map((c) => Number(c.value));
    datos.agotados = (await pedir("agotados", { numeros })).agotados;
    b.textContent = "Guardado";
    setTimeout(() => { b.textContent = "Guardar disponibles"; }, 2000);
  });
});

// Se pone al día solo, salvo que estés escribiendo una guía.
const alDia = () => { if (datos && !document.hidden && ![...document.querySelectorAll('[id^="guia-"]')].some((x) => x.value || x === document.activeElement)) cargar().catch((e) => { if (e.status === 401) mostrarEntrada(); }); };
document.addEventListener("visibilitychange", alDia);
setInterval(alDia, 60000);

cargar().then(revisarAvisos).catch((e) => { if (!datos) mostrarEntrada(); if (e.status !== 401) $("error").textContent = e.message; });
