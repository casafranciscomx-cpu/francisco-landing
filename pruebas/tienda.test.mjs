// Prueba de punta a punta: Worker real (wrangler dev) + Mercado Pago simulado. Uso: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, cpSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const raiz = join(import.meta.dirname, ".."), dir = mkdtempSync(join(tmpdir(), "tienda-"));
const base = "http://127.0.0.1:8799", CLAVE = "clave-de-prueba-larga";
const ordenes = {}, creadas = [];
let mp, w;

const pedir = async (ruta, datos, headers = {}) => {
  const r = await fetch(`${base}/api/${ruta}`, datos === undefined ? { headers } : { method: "POST", headers, body: JSON.stringify(datos) });
  return { status: r.status, d: await r.json() };
};
const panel = {};
const DOM = { calle: "Calle 1", colonia: "Centro", cp: "06000", ciudad: "Cuauhtémoc", estado: "Ciudad de México" };
const abrirSesion = async (headers) => (await fetch(`${base}/api/panel/entrar`, { method: "POST", headers, body: JSON.stringify({ clave: CLAVE }) })).headers.get("set-cookie").split(";")[0];
const pedido = (x) => ({ items: [{ n: 1, c: 2 }], nombre: "Ana Prueba", telefono: "55 1234 5678", entrega: "domicilio", domicilio: DOM, pago: "mercadopago", correo: "ana@example.com", ...x });
const avisar = (id, secreto = "secreto") => {
  const v1 = createHmac("sha256", secreto).update(`id:${id.toLowerCase()};request-id:r1;ts:1;`).digest("hex");
  return pedir(`mercadopago?data.id=${id}&type=order`, { type: "order", data: { id } }, { "x-signature": `ts=1,v1=${v1}`, "x-request-id": "r1" });
};

before(async () => {
  mp = createServer((q, s) => {
    let c = ""; q.on("data", (x) => (c += x)).on("end", () => {
      if (q.method === "POST") {
        const o = { ...JSON.parse(c), id: `ORD${creadas.length + 1}`, status: "created", currency: "MXN", clave: q.headers["x-idempotency-key"] };
        creadas.push(ordenes[o.id] = { ...o, checkout_url: `https://mp.test/${o.id}` });
        return s.end(JSON.stringify(ordenes[o.id]));
      }
      s.end(JSON.stringify(ordenes[q.url.split("/").pop()]));
    });
  }).listen(8798);
  for (const f of ["src", "public", "functions"]) cpSync(join(raiz, f), join(dir, f), { recursive: true });
  symlinkSync(join(raiz, "node_modules"), join(dir, "node_modules"));
  writeFileSync(join(dir, "wrangler.jsonc"), JSON.stringify({ name: "prueba", compatibility_date: "2026-12-01", pages_build_output_dir: "public", d1_databases: [{ binding: "DB", database_name: "casa-francisco", database_id: "local" }] }));
  writeFileSync(join(dir, ".dev.vars"), `MP_ACCESS_TOKEN=x\nMP_WEBHOOK_SECRET=secreto\nPANEL_CLAVE=${CLAVE}\nDEPOSITO_CLABE=012345678901234567\nMP_API=http://127.0.0.1:8798\n`);
  const bin = join(raiz, "node_modules/.bin/wrangler"), env = { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" };
  w = spawn(bin, ["pages", "dev", "--port", "8799", "--ip", "127.0.0.1"], { cwd: dir, env, stdio: "inherit" });
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/api/tienda`)).ok) { panel.cookie = await abrirSesion(); return; } } catch {} await new Promise((r) => setTimeout(r, 500)); }
  throw new Error("La tienda no arrancó");
});
after(() => { if (process.env.DEJAR) return; w.kill(); mp.close(); });

test("pago en línea: precio del servidor, link único y confirmación por Mercado Pago", async () => {
  const { status, d } = await pedir("pedidos", pedido({ items: [{ n: 1, c: 2, precio: 1 }], total: 1 }));
  assert.equal(status, 201);
  assert.equal(d.url, "https://mp.test/ORD1");
  const o = ordenes.ORD1;
  assert.equal(o.total_amount, "747.00");
  assert.equal(o.items.reduce((s, i) => s + i.quantity * Number(i.unit_price), 0), 747);
  assert.equal(o.external_reference, d.token); assert.equal(o.payer.email, "ana@example.com");
  assert.equal((await pedir(`pedidos/${d.token}/pagar`, {})).d.url, "https://mp.test/ORD1");
  assert.equal(creadas.length, 1);

  const enPanel = async () => (await pedir("panel/pedidos", undefined, panel)).d.pedidos.find((p) => p.token === d.token).estado;
  o.status = "processed"; o.total_amount = "1.00"; await avisar("ORD1"); assert.equal(await enPanel(), "pendiente");
  o.status = "processing"; o.total_amount = "747.00"; await avisar("ORD1"); assert.equal(await enPanel(), "pendiente");
  assert.equal((await pedir(`pedidos/${d.token}/pagar`, {})).status, 409);
  o.status = "processed";
  assert.equal((await avisar("ORD1", "otro")).status, 401); assert.equal(await enPanel(), "pendiente");
  assert.equal((await avisar("ORD1")).status, 200); assert.equal(await enPanel(), "pagado");
  assert.equal((await pedir(`pedidos/${d.token}/pagar`, {})).status, 409);
  o.status = "refunded"; await avisar("ORD1"); assert.equal(await enPanel(), "reembolsado");
});

test("pago en línea: orden vencida se renueva y el ticket confirma aunque no llegue el aviso", async () => {
  const { d } = await pedir("pedidos", pedido());
  const vieja = creadas.at(-1);
  vieja.status = "expired";
  const { d: r } = await pedir(`pedidos/${d.token}/pagar`, {});
  const nueva = creadas.at(-1);
  assert.notEqual(nueva.id, vieja.id); assert.notEqual(nueva.clave, vieja.clave); assert.equal(r.url, nueva.checkout_url);
  nueva.status = "processed";
  assert.equal((await pedir(`pedidos/${d.token}`)).d.estado, "pagado");
});

test("depósito con envío: ticket con CLABE y confirmación desde el panel", async () => {
  const { d } = await pedir("pedidos", pedido({ pago: "deposito" }));
  const t = (await pedir(`pedidos/${d.token}`)).d;
  assert.equal(t.total, 747); assert.equal(t.deposito.clabe, "012345678901234567");
  assert.equal((await pedir("panel/pedidos")).status, 401);
  const { d: l } = await pedir("panel/pedidos", undefined, panel);
  const p = l.pedidos.find((x) => x.token === d.token);
  assert.deepEqual(p.domicilio, DOM); assert.equal(t.direccion, "Calle 1, Centro, C.P. 06000, Cuauhtémoc, Ciudad de México"); assert.equal(t.domicilio, undefined);
  await pedir(`panel/pedidos/${p.id}`, { estado: "pagado" }, panel);
  const t2 = (await pedir(`pedidos/${d.token}`)).d;
  assert.equal(t2.estado, "pagado"); assert.equal(t2.deposito, null);
});

test("envío: $149 hasta 7 perfumes y gratis desde 8", async () => {
  for (const [c, total] of [[7, 7 * 299 + 149], [8, 8 * 299]]) {
    const { d } = await pedir("pedidos", pedido({ pago: "deposito", items: [{ n: 1, c: 3 }, { n: 2, c: c - 3 }] }));
    assert.equal((await pedir(`pedidos/${d.token}`)).d.total, total);
  }
});

test("rechaza carritos y datos inválidos, y aromas agotados", async () => {
  for (const x of [{ items: [] }, { items: [{ n: 92, c: 1 }] }, { items: [{ n: 1, c: -1 }] }, { items: [{ n: 1, c: 1.5 }] }, { items: [{ n: 1, c: 21 }] },
    { telefono: "123" }, { nombre: "" }, { domicilio: null }, { domicilio: { ...DOM, calle: "" } }, { domicilio: { ...DOM, cp: "0600" } }, { domicilio: { ...DOM, estado: "Texas" } }, { entrega: "persona" }, { entrega: "constructor" }, { pago: "efectivo" }, { correo: "ana" }])
    assert.equal((await pedir("pedidos", pedido(x))).status, 400, JSON.stringify(x));
  assert.deepEqual((await pedir("panel/agotados", { numeros: [1, 5, 999] }, panel)).d.agotados, [1, 5]);
  assert.equal((await pedir("pedidos", pedido())).status, 409);
  assert.deepEqual((await pedir("tienda")).d.agotados, [1, 5]);
  await pedir("panel/agotados", { numeros: [] }, panel);
  assert.equal((await pedir("pedidos/abc")).status, 404);
});

test("panel: sesión, envío con guía, ventas y avisos", async () => {
  assert.equal((await pedir("panel/entrar", { clave: "otra-clave-equivocada" })).status, 401);
  const r = await fetch(`${base}/api/panel/entrar`, { method: "POST", body: JSON.stringify({ clave: CLAVE }) });
  const galleta = r.headers.get("set-cookie");
  assert.match(galleta, /HttpOnly; Secure; SameSite=Strict/);
  const sesion = { cookie: galleta.split(";")[0] };
  const falsa = sesion.cookie.replace(/=\d/, "=9");
  assert.equal((await pedir("panel/pedidos", undefined, { cookie: falsa })).status, 401);
  assert.equal((await pedir("panel/pedidos", undefined, { cookie: "sesion=99999999999999.abc" })).status, 401);

  const antes = (await pedir("panel/pedidos", undefined, sesion)).d.ventas;
  const { d } = await pedir("pedidos", pedido({ items: [{ n: 7, c: 9 }] }));
  assert.deepEqual((await pedir("panel/pedidos", undefined, sesion)).d.ventas, antes);
  creadas.at(-1).status = "processed"; await avisar(creadas.at(-1).id);
  const { pedidos, ventas } = (await pedir("panel/pedidos", undefined, sesion)).d;
  for (const k of ["hoy", "semana", "mes", "todo"]) {
    assert.equal(ventas[k].dinero - antes[k].dinero, 9 * 299); assert.equal(ventas[k].frascos - antes[k].frascos, 9); assert.equal(ventas[k].pedidos - antes[k].pedidos, 1);
    assert.deepEqual(ventas[k].aromas[0].n, 7);
  }
  await pedir(`panel/pedidos/${pedidos[0].id}`, { estado: "enviado", guia: " ABC 123 " }, sesion);
  const t = (await pedir(`pedidos/${d.token}`)).d;
  assert.equal(t.estado, "enviado"); assert.equal(t.guia, "ABC 123");

  assert.equal((await pedir("panel/avisos")).status, 401);
  const { llave } = (await pedir("panel/avisos", undefined, sesion)).d;
  assert.equal(Buffer.from(llave, "base64url").length, 65);
  assert.equal((await pedir("panel/avisos", undefined, sesion)).d.llave, llave);
  for (const destino of ["http://127.0.0.1:8798/x", "https://push.apple.com.malo.mx/x", "https://malo.mx/push.apple.com/"]) assert.equal((await pedir("panel/avisos", { destino }, sesion)).status, 400);
});

test("panel: los intentos de clave se limitan por conexión y no dejan fuera al dueño", async () => {
  const probar = (clave, ip) => pedir("panel/entrar", { clave }, { "cf-connecting-ip": ip });
  assert.equal((await pedir("panel/pedidos", undefined, { authorization: `Bearer ${CLAVE}` })).status, 401);
  const r = await Promise.all(Array.from({ length: 20 }, (_, i) => probar(`clave-equivocada-${i}`, "203.0.113.9")));
  assert.equal(r.filter((x) => x.status === 401).length, 8); assert.equal(r.filter((x) => x.status === 429).length, 12);
  assert.equal((await probar(CLAVE, "203.0.113.9")).status, 429);
  assert.equal((await pedir("panel/pedidos", undefined, { ...panel, "cf-connecting-ip": "203.0.113.9" })).status, 200);
  assert.equal((await probar(CLAVE, "198.51.100.4")).status, 200);
  for (let i = 0; i < 8; i++) assert.equal((await probar("clave-equivocada", `2001:db8:1:2::${i + 1}`)).status, 401);
  assert.equal((await probar(CLAVE, "2001:0db8:1:2:ffff::9")).status, 429);
  assert.equal((await probar(CLAVE, "2001:db8:1:3::1")).status, 200);
  for (let i = 0; i < 3; i++) { for (let j = 0; j < 5; j++) await probar("mala", "198.51.100.5"); assert.equal((await probar(CLAVE, "198.51.100.5")).status, 200); }
});
