import { AROMAS } from "./aromas.js";

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pesos = (n) => `$${n.toLocaleString("es-MX")}`;
const cuenta = (l) => `${l.length} ${l.length === 1 ? "pedido" : "pedidos"}`;
const SIGUIENTE = { pendiente: ["pagado", "Marcar pagado"], pagado: ["enviado", "Marcar enviado"], enviado: ["entregado", "Marcar entregado"] };
let clave = sessionStorage.getItem("clave") ?? "";

async function pedir(ruta, datos) {
  const r = await fetch(`/api/panel/${ruta}`, {
    method: datos ? "POST" : "GET",
    headers: { authorization: `Bearer ${clave}`, "content-type": "application/json" },
    body: datos && JSON.stringify(datos),
  });
  const c = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(c.error || "Algo falló. Inténtalo de nuevo.");
  return c;
}

async function intentar(accion) {
  $("error").textContent = "";
  try { await accion(); } catch (e) { $("error").textContent = e.message; }
}

async function cargar() {
  const { pedidos, agotados } = await pedir("pedidos");
  sessionStorage.setItem("clave", clave);
  $("entrar").hidden = true;
  $("panel").hidden = false;
  const cobrados = pedidos.filter((p) => ["pagado", "enviado", "entregado"].includes(p.estado));
  const pendientes = pedidos.filter((p) => p.estado === "pendiente");
  const suma = (l) => l.reduce((s, p) => s + p.total, 0);
  $("pedidos").innerHTML = `<div class="cifras"><div><b>${pesos(suma(cobrados))}</b>cobrado en ${cuenta(cobrados)}</div><div><b>${pesos(suma(pendientes))}</b>por cobrar en ${cuenta(pendientes)}</div></div>` +
    (pedidos.map(tarjeta).join("") || "<p>Todavía no hay pedidos.</p>");
  const fuera = new Set(agotados);
  $("tachas").innerHTML = AROMAS.map((a) => `<label class="tacha"><input type="checkbox" value="${a.n}"${fuera.has(a.n) ? "" : " checked"}>Nº ${String(a.n).padStart(2, "0")} · ${esc(a.nombre)}</label>`).join("");
}

function tarjeta(p) {
  const sig = SIGUIENTE[p.estado];
  return `<article class="pedido">
    <header><span>${p.folio} · ${esc(p.estado)}</span><span>${pesos(p.total)}</span></header>
    <p>${esc(p.nombre)} · ${p.telefono} · ${new Date(p.creado).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })}</p>
    <p>${p.items.map((i) => `<b>${i.c} × Nº ${i.n}</b> ${esc(i.nombre)}`).join("<br>")}</p>
    <p>${p.pago === "deposito" ? "Depósito" : "Mercado Pago"} · ${p.entrega === "domicilio" ? esc(p.direccion) : "Entrega en persona"}</p>
    <div class="acciones">
      ${sig ? `<button type="button" class="principal" data-id="${p.id}" data-estado="${sig[0]}">${sig[1]}</button>` : ""}
      <a href="https://wa.me/52${p.telefono}" target="_blank" rel="noopener">WhatsApp</a>
      <a href="/?ticket=${p.token}" target="_blank" rel="noopener">Ticket</a>
      ${p.estado === "pendiente" ? `<button type="button" data-id="${p.id}" data-estado="cancelado">Cancelar</button>` : ""}
    </div></article>`;
}

$("entrar").addEventListener("submit", (ev) => { ev.preventDefault(); clave = $("clave").value.trim(); intentar(cargar); });
$("panel").addEventListener("click", (ev) => {
  const b = ev.target.closest("button");
  if (!b) return;
  if (b.dataset.seccion) {
    for (const x of b.parentElement.children) x.setAttribute("aria-pressed", x === b);
    $("pedidos").hidden = b.dataset.seccion !== "pedidos";
    $("aromas").hidden = b.dataset.seccion !== "aromas";
  } else if (b.dataset.estado) intentar(async () => { b.disabled = true; await pedir(`pedidos/${b.dataset.id}`, { estado: b.dataset.estado }).finally(() => { b.disabled = false; }); await cargar(); });
  else if (b.id === "todos" || b.id === "ninguno") for (const c of $("tachas").querySelectorAll("input")) c.checked = b.id === "todos";
  else if (b.id === "guardar") intentar(async () => {
    await pedir("agotados", { numeros: [...$("tachas").querySelectorAll("input:not(:checked)")].map((c) => Number(c.value)) });
    b.textContent = "Guardado";
    setTimeout(() => { b.textContent = "Guardar disponibles"; }, 2000);
  });
});
if (clave) intentar(cargar);
