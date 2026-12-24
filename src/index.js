import { AROMAS } from "../public/aromas.js";
import { CONFIG, ESTADOS_MX, enUnaLinea } from "../public/config.js";

const POR_NUMERO = new Map(AROMAS.map((a) => [a.n, a]));
const MP = "https://api.mercadopago.com";
const ESTADOS = ["pendiente", "pagado", "enviado", "entregado", "cancelado", "reembolsado"];

class Falla extends Error {
  constructor(mensaje, status = 400) { super(mensaje); this.status = status; }
}

const json = (datos, status = 200) =>
  new Response(JSON.stringify(datos), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

// Las tablas se crean solas la primera vez, así no hay que preparar la base a mano.
const TABLAS = [
  `CREATE TABLE IF NOT EXISTS pedidos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token TEXT NOT NULL UNIQUE,
    creado TEXT NOT NULL,
    nombre TEXT NOT NULL,
    telefono TEXT NOT NULL,
    entrega TEXT NOT NULL,
    direccion TEXT NOT NULL DEFAULT '',
    domicilio TEXT,
    envio INTEGER NOT NULL DEFAULT 0,
    items TEXT NOT NULL,
    total INTEGER NOT NULL,
    pago TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'pendiente',
    pagado TEXT,
    correo TEXT NOT NULL DEFAULT '',
    mp_orden TEXT,
    mp_url TEXT,
    mp_pago TEXT
  )`,
  "CREATE TABLE IF NOT EXISTS agotados (numero INTEGER PRIMARY KEY)",
  "CREATE TABLE IF NOT EXISTS ajustes (clave TEXT PRIMARY KEY, valor TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS avisos (destino TEXT PRIMARY KEY)",
  "CREATE TABLE IF NOT EXISTS intentos (origen TEXT PRIMARY KEY, cuantos INTEGER NOT NULL, desde INTEGER NOT NULL)",
];
// Columnas que llegaron después de crear la tabla.
const COLUMNAS = ["guia TEXT NOT NULL DEFAULT ''", "enviado TEXT"];
let baseLista = false;

async function prepararBase(db) {
  if (baseLista) return;
  await db.batch(TABLAS.map((t) => db.prepare(t)));
  const { results } = await db.prepare("SELECT name FROM pragma_table_info('pedidos')").all();
  const hay = new Set(results.map((c) => c.name));
  for (const c of COLUMNAS) if (!hay.has(c.split(" ")[0])) {
    try { await db.prepare(`ALTER TABLE pedidos ADD COLUMN ${c}`).run(); } catch (e) { if (!/duplicate column/i.test(e.message)) throw e; }
  }
  baseLista = true;
}

export async function atender(req, env) {
  try {
    if (env.DB) await prepararBase(env.DB);
    return await ruta(req, env, new URL(req.url));
  } catch (e) {
    if (e instanceof Falla) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Algo falló de nuestro lado. Inténtalo de nuevo." }, 500);
  }
}

async function ruta(req, env, url) {
  const [, , a, b, c] = url.pathname.split("/");
  const m = req.method;
  if (a === "tienda" && m === "GET") return json(await tienda(env));
  if (!env.DB) throw new Falla("Los pedidos en línea todavía no están activos. Escríbenos por WhatsApp.", 503);
  if (a === "pedidos" && !b && m === "POST") return json(await crearPedido(await cuerpo(req), env, url.origin), 201);
  if (a === "pedidos" && b && !c && m === "GET") return json(publico(await alDia(env, await buscar(env, b)), env));
  if (a === "pedidos" && b && c === "pagar" && m === "POST") return json({ url: await linkDePago(await buscar(env, b), env, url.origin) });
  if (a === "mercadopago" && m === "POST") return avisoMercadoPago(req, env, url);
  if (a === "panel") {
    if (b === "entrar" && m === "POST") return entrar(req, env);
    if (b === "salir" && m === "POST") return conSesion(json({ ok: true }), "", 0);
    await exigirClave(req, env);
    if (b === "avisos" && m === "GET") return json({ llave: (await llaveAvisos(env)).publica });
    if (b === "avisos" && m === "POST") return json(await activarAvisos(env, await cuerpo(req)));
    if (b === "aviso" && m === "GET") return json(JSON.parse(await ajuste(env, "aviso") ?? "{}"));
    if (b === "pedidos" && !c && m === "GET") return json(await listar(env));
    if (b === "pedidos" && c && m === "POST") return json(await cambiarEstado(env, Number(c), await cuerpo(req)));
    if (b === "agotados" && m === "POST") return json(await guardarAgotados(env, await cuerpo(req)));
  }
  throw new Falla("No encontrado", 404);
}

async function cuerpo(req) {
  const texto = await req.text();
  if (texto.length > 10000) throw new Falla("Solicitud demasiado grande", 413);
  try { return JSON.parse(texto) ?? {}; } catch { throw new Falla("Solicitud inválida"); }
}

// ---------- Tienda ----------

// Sin base de datos no se pueden guardar pedidos: la página los manda por WhatsApp.
// Mercado Pago necesita sus dos claves: sin la del aviso, un pago cobrado nunca se marcaría como pagado.
const pagos = (env) => ({ mercadopago: Boolean(env.DB && env.MP_ACCESS_TOKEN && env.MP_WEBHOOK_SECRET), deposito: Boolean(env.DB && env.DEPOSITO_CLABE) });

// El repositorio es público: los datos bancarios viven como variables en Cloudflare.
const datosDeposito = (env) => ({
  clabe: env.DEPOSITO_CLABE, banco: env.DEPOSITO_BANCO ?? "", beneficiario: env.DEPOSITO_BENEFICIARIO ?? "", tarjeta: env.DEPOSITO_TARJETA ?? "",
});

async function agotados(env) {
  if (!env.DB) return [];
  const { results } = await env.DB.prepare("SELECT numero FROM agotados ORDER BY numero").all();
  return results.map((r) => r.numero);
}

async function tienda(env) {
  const { precio, presentacion, maxPorPedido, whatsapp, entrega } = CONFIG;
  return { precio, presentacion, maxPorPedido, whatsapp, entrega, pagos: pagos(env), agotados: await agotados(env) };
}

const limpio = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function validarDomicilio(d) {
  const r = { calle: limpio(d?.calle, 110), colonia: limpio(d?.colonia, 80), cp: limpio(d?.cp, 10), ciudad: limpio(d?.ciudad, 80), estado: limpio(d?.estado, 40) };
  if (r.calle.length < 4 || r.colonia.length < 2 || r.ciudad.length < 2) throw new Falla("Escribe tu dirección completa");
  if (!/^\d{5}$/.test(r.cp)) throw new Falla("El código postal lleva 5 dígitos");
  if (!ESTADOS_MX.includes(r.estado)) throw new Falla("Elige tu estado");
  return r;
}

async function crearPedido(d, env, origen) {
  // El navegador solo manda número y cantidad: nombres y precios se toman siempre de aquí.
  const fuera = new Set(await agotados(env));
  const cantidades = new Map();
  for (const it of Array.isArray(d.items) ? d.items : []) {
    const n = Number(it?.n), c = Number(it?.c);
    if (!POR_NUMERO.has(n) || !Number.isInteger(c) || c < 1) throw new Falla("Hay un aroma inválido en tu carrito");
    cantidades.set(n, (cantidades.get(n) ?? 0) + c);
  }
  if (!cantidades.size) throw new Falla("Tu carrito está vacío");
  const sinExistencia = [...cantidades.keys()].filter((n) => fuera.has(n));
  if (sinExistencia.length) throw new Falla(`Se acaba de agotar: Nº ${sinExistencia.join(", Nº ")}. Quítalo para continuar.`, 409);
  const piezas = [...cantidades.values()].reduce((s, c) => s + c, 0);
  if (piezas > CONFIG.maxPorPedido) throw new Falla(`Máximo ${CONFIG.maxPorPedido} frascos por pedido`);

  const nombre = limpio(d.nombre, 80);
  const telefono = String(d.telefono ?? "").replace(/\D/g, "").slice(-10);
  if (nombre.length < 3) throw new Falla("Escribe tu nombre");
  if (telefono.length !== 10) throw new Falla("El WhatsApp debe tener 10 dígitos");

  const entrega = Object.hasOwn(CONFIG.entrega, d.entrega) ? CONFIG.entrega[d.entrega] : null;
  if (!entrega?.activo || entrega.costo == null) throw new Falla("Elige cómo quieres recibirlo");
  const domicilio = d.entrega === "domicilio" ? validarDomicilio(d.domicilio) : null;
  const direccion = domicilio ? enUnaLinea(domicilio) : "";
  if (!["mercadopago", "deposito"].includes(d.pago) || !pagos(env)[d.pago]) throw new Falla("Elige cómo quieres pagar");
  const correo = d.pago === "mercadopago" ? limpio(d.correo, 128) : "";
  if (d.pago === "mercadopago" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo)) throw new Falla("Escribe tu correo para el pago en línea");

  const items = [...cantidades].map(([n, c]) => ({ n, c, nombre: POR_NUMERO.get(n).nombre, precio: CONFIG.precio }));
  const envio = entrega.gratisDesde && piezas >= entrega.gratisDesde ? 0 : entrega.costo;
  const total = items.reduce((s, i) => s + i.c * i.precio, 0) + envio;
  const token = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");
  await env.DB.prepare(
    `INSERT INTO pedidos (token, creado, nombre, telefono, entrega, direccion, domicilio, envio, items, total, pago, correo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(token, new Date().toISOString(), nombre, telefono, d.entrega, direccion, domicilio && JSON.stringify(domicilio), envio, JSON.stringify(items), total, d.pago, correo).run();

  if (d.pago === "deposito") await avisar(env, "Pedido por depósito", `${piezas} ${piezas === 1 ? "frasco" : "frascos"}, $${total.toLocaleString("es-MX")}. Falta su comprobante.`);

  let ir = null;
  if (d.pago === "mercadopago") {
    // Si Mercado Pago no responde, el pedido ya existe y el ticket ofrece "Pagar ahora".
    try { ir = await linkDePago(await buscar(env, token), env, origen); } catch (e) { console.error(e); }
  }
  return { token, url: ir };
}

async function buscar(env, token) {
  const p = /^[0-9a-f]{32}$/.test(token) && (await env.DB.prepare("SELECT * FROM pedidos WHERE token = ?").bind(token).first());
  if (!p) throw new Falla("No encontramos ese pedido", 404);
  return p;
}

const folio = (p) => `F-${1000 + p.id}`;

function publico(p, env) {
  const { token, creado, nombre, telefono, entrega, direccion, envio, total, pago, estado, pagado, guia } = p;
  return {
    folio: folio(p), token, creado, nombre, telefono, entrega, direccion, envio, total, pago, estado, pagado, guia,
    items: JSON.parse(p.items),
    deposito: pago === "deposito" && estado === "pendiente" ? datosDeposito(env) : null,
  };
}

// ---------- Mercado Pago ----------

async function mp(env, ruta, opciones = {}) {
  const r = await fetch((env.MP_API || MP) + ruta, {
    ...opciones,
    headers: { authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, "content-type": "application/json", ...opciones.headers },
  });
  if (!r.ok) throw new Error(`Mercado Pago ${ruta} respondió ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r.json();
}

const importe = (n) => n.toFixed(2);

async function linkDePago(p, env, origen) {
  if (p.pago === "mercadopago" && p.estado === "pendiente" && p.mp_orden) {
    const orden = await mp(env, `/v1/orders/${p.mp_orden}`);
    p = await aplicarOrden(env, p, orden);
    if (orden.status === "processing") throw new Falla("Mercado Pago está revisando tu pago. Tu ticket se actualiza solo.", 409);
    if (p.estado === "pendiente" && !["failed", "canceled", "expired"].includes(orden.status)) return p.mp_url;
  }
  if (p.pago !== "mercadopago" || p.estado !== "pendiente") throw new Falla("Este pedido ya no está pendiente de pago", 409);
  const items = JSON.parse(p.items).map((i) => ({
    external_code: String(i.n), title: `Francisco Parfum Nº ${i.n} · ${CONFIG.presentacion}`,
    quantity: i.c, unit_price: importe(i.precio),
  }));
  if (p.envio) items.push({ external_code: "envio", title: "Envío a domicilio", quantity: 1, unit_price: importe(p.envio) });
  const regreso = `${origen}/?ticket=${p.token}`;
  const orden = await mp(env, "/v1/orders", {
    method: "POST",
    // La clave cambia solo si la orden anterior venció o falló: dos toques seguidos no crean dos cobros.
    headers: { "x-idempotency-key": `${p.token}-${p.mp_orden ?? "1"}` },
    body: JSON.stringify({
      type: "online",
      processing_mode: "manual",
      total_amount: importe(p.total),
      external_reference: p.token,
      payer: { email: p.correo },
      items,
      config: { online: { success_url: regreso, pending_url: regreso, failure_url: regreso, auto_return: "approved" } },
    }),
  });
  await env.DB.prepare("UPDATE pedidos SET mp_orden = ?, mp_url = ? WHERE id = ?").bind(orden.id, orden.checkout_url, p.id).run();
  return orden.checkout_url;
}

// Pone en el pedido lo que diga Mercado Pago. `orden` siempre viene de consultar su API, nunca del aviso.
async function aplicarOrden(env, p, orden) {
  if (orden.status === "processed" && (orden.currency ?? "MXN") === "MXN" && Number(orden.total_amount) >= p.total) {
    // Un pago aprobado gana aunque el pedido se haya cancelado: el dinero ya entró y hay que verlo.
    const r = await env.DB.prepare(
      "UPDATE pedidos SET estado = 'pagado', pagado = ?, mp_pago = ? WHERE id = ? AND estado IN ('pendiente', 'cancelado')",
    ).bind(new Date().toISOString(), orden.id, p.id).run();
    if (r.meta.changes) {
      const piezas = JSON.parse(p.items).reduce((s, i) => s + i.c, 0);
      await avisar(env, `Te pagaron ${folio(p)}`, `${piezas} ${piezas === 1 ? "frasco" : "frascos"}, $${p.total.toLocaleString("es-MX")}. Falta enviarlo.`);
    }
  } else if (["refunded", "charged_back"].includes(orden.status)) {
    await env.DB.prepare("UPDATE pedidos SET estado = 'reembolsado' WHERE id = ? AND mp_pago = ?").bind(p.id, orden.id).run();
  }
  return buscar(env, p.token);
}

// Al ver el ticket se consulta el pago, por si el aviso de Mercado Pago tarda o no llega.
async function alDia(env, p) {
  if (p.estado !== "pendiente" || !p.mp_orden) return p;
  try { return await aplicarOrden(env, p, await mp(env, `/v1/orders/${p.mp_orden}`)); } catch (e) { console.error(e); return p; }
}

async function avisoMercadoPago(req, env, url) {
  const d = await cuerpo(req);
  const id = String(url.searchParams.get("data.id") ?? d.data?.id ?? "");
  if (!/^ORD[A-Z0-9]+$/i.test(id)) return json({ ok: true });
  if (!(await firmaValida(req, env, id))) throw new Falla("Firma inválida", 401);
  // El aviso solo dice "revisa esta orden": el estado real se consulta directo a Mercado Pago.
  const orden = await mp(env, `/v1/orders/${id.toUpperCase()}`);
  const p = await env.DB.prepare("SELECT * FROM pedidos WHERE token = ?").bind(String(orden.external_reference ?? "")).first();
  if (p) await aplicarOrden(env, p, orden);
  return json({ ok: true });
}

async function firmaValida(req, env, id) {
  if (!env.MP_WEBHOOK_SECRET) return false;
  const partes = Object.fromEntries((req.headers.get("x-signature") ?? "").split(",").map((x) => x.trim().split("=")));
  if (!partes.ts || !partes.v1) return false;
  const reqId = req.headers.get("x-request-id");
  const texto = `id:${id.toLowerCase()};${reqId ? `request-id:${reqId};` : ""}ts:${partes.ts};`;
  return iguales(await hmac(env.MP_WEBHOOK_SECRET, texto), partes.v1);
}

async function hmac(secreto, texto) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secreto), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const h = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texto));
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

function iguales(a, b) {
  if (a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return dif === 0;
}

// ---------- Panel ----------

const DIAS_SESION = 60;
const claveBuena = (env, dada) => Boolean(env.PANEL_CLAVE) && env.PANEL_CLAVE.length >= 16 && iguales(String(dada ?? ""), env.PANEL_CLAVE);
const firmaSesion = (env, vence) => hmac(env.PANEL_CLAVE, `sesion:${vence}`);

function conSesion(r, valor, segundos) {
  r.headers.append("set-cookie", `sesion=${valor}; Path=/api/panel; Max-Age=${segundos}; HttpOnly; Secure; SameSite=Strict`);
  return r;
}

// Límite por conexión, no para todos: quien falle muchas veces se bloquea a sí mismo, no a Paco,
// y una sesión ya abierta no pasa por aquí. Se cuenta antes de comparar para que no sirva mandar muchos a la vez.
const MAX_INTENTOS = 8, ESPERA = 15 * 6e4;

function origenDe(req) {
  const ip = req.headers.get("cf-connecting-ip") ?? "";
  if (!ip.includes(":")) return ip;
  // En IPv6 cada casa recibe un bloque /64 completo: se cuenta el bloque.
  const [izq, der] = ip.split("::"), a = izq.split(":").filter(Boolean), b = (der ?? "").split(":").filter(Boolean);
  const grupos = der === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  return grupos.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":");
}

async function contarIntento(env, origen) {
  const ahora = Date.now();
  await env.DB.prepare("DELETE FROM intentos WHERE desde < ?").bind(ahora - ESPERA).run();
  const cuantos = await env.DB.prepare(
    "INSERT INTO intentos (origen, cuantos, desde) VALUES (?, 1, ?) ON CONFLICT (origen) DO UPDATE SET cuantos = cuantos + 1 RETURNING cuantos",
  ).bind(origen, ahora).first("cuantos");
  if (cuantos > MAX_INTENTOS) throw new Falla("Demasiados intentos. Espera 15 minutos y vuelve a probar.", 429);
}

async function entrar(req, env) {
  const { clave } = await cuerpo(req), origen = origenDe(req);
  await contarIntento(env, origen);
  if (!claveBuena(env, clave)) throw new Falla("Clave incorrecta", 401);
  await env.DB.prepare("DELETE FROM intentos WHERE origen = ?").bind(origen).run();
  const vence = Date.now() + DIAS_SESION * 864e5;
  return conSesion(json({ ok: true }), `${vence}.${await firmaSesion(env, vence)}`, DIAS_SESION * 86400);
}

// La clave solo se acepta en entrar(), donde se cuentan los intentos; lo demás pide la sesión.
// La sesión se firma con PANEL_CLAVE: cambiar la clave cierra todas las sesiones.
async function exigirClave(req, env) {
  const [, vence, firma] = /(?:^|;\s*)sesion=(\d+)\.([0-9a-f]{64})/.exec(req.headers.get("cookie") ?? "") ?? [];
  if (!vence || !claveBuena(env, env.PANEL_CLAVE) || Number(vence) < Date.now() || !iguales(firma, await firmaSesion(env, vence))) throw new Falla("Inicia sesión para continuar", 401);
}

async function listar(env) {
  const { results } = await env.DB.prepare("SELECT * FROM pedidos ORDER BY id DESC LIMIT 300").all();
  return { pedidos: results.map((p) => ({ id: p.id, ...publico(p, env), correo: p.correo, domicilio: JSON.parse(p.domicilio) })), agotados: await agotados(env), ventas: await ventas(env) };
}

// Solo cuenta lo pagado, por la fecha en que se pagó, con el día del centro de México (UTC-6).
async function ventas(env) {
  const { results } = await env.DB.prepare(
    "SELECT COALESCE(pagado, creado) AS fecha, total, envio, items FROM pedidos WHERE estado IN ('pagado', 'enviado', 'entregado')",
  ).all();
  const dia = (ms) => new Date(ms - 6 * 36e5).toISOString().slice(0, 10);
  const hoy = dia(Date.now()), hace6 = dia(Date.now() - 6 * 864e5);
  const dentro = { hoy: (d) => d === hoy, semana: (d) => d >= hace6, mes: (d) => d.slice(0, 7) === hoy.slice(0, 7), todo: () => true };
  return Object.fromEntries(Object.entries(dentro).map(([k, va]) => {
    const r = { pedidos: 0, frascos: 0, dinero: 0, envios: 0 }, porAroma = new Map();
    for (const p of results) {
      if (!va(dia(Date.parse(p.fecha)))) continue;
      r.pedidos++; r.dinero += p.total; r.envios += p.envio;
      for (const i of JSON.parse(p.items)) { r.frascos += i.c; porAroma.set(i.n, (porAroma.get(i.n) ?? 0) + i.c); }
    }
    r.aromas = [...porAroma].sort((x, y) => y[1] - x[1] || x[0] - y[0]).slice(0, 10).map(([n, c]) => ({ n, c, nombre: POR_NUMERO.get(n)?.nombre ?? "" }));
    return [k, r];
  }));
}

async function cambiarEstado(env, id, { estado, guia }) {
  if (!ESTADOS.includes(estado)) throw new Falla("Estado inválido");
  const r = await env.DB.prepare(
    `UPDATE pedidos SET estado = ?1, pagado = CASE WHEN ?1 = 'pagado' THEN COALESCE(pagado, ?2) ELSE pagado END,
       enviado = CASE WHEN ?1 = 'enviado' THEN COALESCE(enviado, ?2) ELSE enviado END, guia = COALESCE(?4, guia) WHERE id = ?3`,
  ).bind(estado, new Date().toISOString(), id, guia == null ? null : limpio(guia, 60)).run();
  if (!r.meta.changes) throw new Falla("No encontramos ese pedido", 404);
  return { ok: true };
}

async function guardarAgotados(env, { numeros }) {
  if (!Array.isArray(numeros)) throw new Falla("Lista inválida");
  const validos = [...new Set(numeros.map(Number))].filter((n) => POR_NUMERO.has(n));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM agotados"),
    env.DB.prepare("INSERT INTO agotados (numero) SELECT value FROM json_each(?)").bind(JSON.stringify(validos)),
  ]);
  return { agotados: validos };
}

// ---------- Avisos al celular (Web Push, sin servicios de terceros) ----------

const b64 = (x) => btoa(String.fromCharCode(...new Uint8Array(x))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64Texto = (x) => b64(new TextEncoder().encode(JSON.stringify(x)));
const ajuste = (env, clave) => env.DB.prepare("SELECT valor FROM ajustes WHERE clave = ?").bind(clave).first("valor");
// Solo los servicios de avisos de Apple, Google, Mozilla y Microsoft.
const SERVICIOS = /^https:\/\/([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;

// La llave que identifica a la tienda se crea sola la primera vez y vive en la base.
async function llaveAvisos(env) {
  let valor = await ajuste(env, "llave_avisos");
  if (!valor) {
    const par = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const nueva = { publica: b64(await crypto.subtle.exportKey("raw", par.publicKey)), privada: await crypto.subtle.exportKey("jwk", par.privateKey) };
    await env.DB.prepare("INSERT OR IGNORE INTO ajustes (clave, valor) VALUES ('llave_avisos', ?)").bind(JSON.stringify(nueva)).run();
    valor = await ajuste(env, "llave_avisos");
  }
  return JSON.parse(valor);
}

async function activarAvisos(env, { destino }) {
  if (typeof destino !== "string" || destino.length > 1000 || !SERVICIOS.test(destino)) throw new Falla("Este navegador no permite avisos");
  await env.DB.prepare("INSERT OR IGNORE INTO avisos (destino) VALUES (?)").bind(destino).run();
  await avisar(env, "Avisos activados", "Aquí te avisamos cuando te paguen un pedido.");
  return { ok: true };
}

// El aviso viaja vacío: el teléfono pide el texto al panel con su sesión. Si algo falla, el pedido sigue.
async function avisar(env, titulo, texto) {
  try {
    const { results } = await env.DB.prepare("SELECT destino FROM avisos").all();
    if (!results.length) return;
    await env.DB.prepare("INSERT OR REPLACE INTO ajustes (clave, valor) VALUES ('aviso', ?)").bind(JSON.stringify({ titulo, texto })).run();
    const { publica, privada } = await llaveAvisos(env);
    const k = await crypto.subtle.importKey("jwk", privada, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    await Promise.all(results.map(async ({ destino }) => {
      const base = `${b64Texto({ typ: "JWT", alg: "ES256" })}.${b64Texto({ aud: new URL(destino).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: "https://casafrancisco.com.mx" })}`;
      const firma = b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k, new TextEncoder().encode(base)));
      const r = await fetch(destino, { method: "POST", headers: { authorization: `vapid t=${base}.${firma}, k=${publica}`, ttl: "86400", urgency: "high" }, signal: AbortSignal.timeout(5000) });
      if (r.status === 404 || r.status === 410) await env.DB.prepare("DELETE FROM avisos WHERE destino = ?").bind(destino).run();
      else if (!r.ok) console.error(`Aviso ${r.status}: ${(await r.text()).slice(0, 200)}`);
    }));
  } catch (e) { console.error(e); }
}
