// Precio, envío y WhatsApp de la tienda. Lo usan la página y el servidor.
// Claves y datos bancarios NO van aquí (el repositorio es público): ver README.
export const CONFIG = {
  precio: 299,                 // MXN por frasco
  presentacion: "35 ml",
  maxPorPedido: 20,            // frascos por pedido
  whatsapp: "528181491843",    // 52 + 10 dígitos, sin signos. Ej. 525512345678
  entrega: {
    domicilio: { activo: true, costo: 149, gratisDesde: 8, detalle: "A todo México. Gratis desde 8 perfumes." },
    persona: { activo: false, costo: 0, detalle: "Acordamos punto y hora por WhatsApp." },
  },
};

// Dirección por partes: las paqueterías la piden así para generar las guías.
export const ESTADOS_MX = [
  "Aguascalientes", "Baja California", "Baja California Sur", "Campeche", "Chiapas", "Chihuahua", "Ciudad de México", "Coahuila",
  "Colima", "Durango", "Estado de México", "Guanajuato", "Guerrero", "Hidalgo", "Jalisco", "Michoacán", "Morelos", "Nayarit",
  "Nuevo León", "Oaxaca", "Puebla", "Querétaro", "Quintana Roo", "San Luis Potosí", "Sinaloa", "Sonora", "Tabasco", "Tamaulipas",
  "Tlaxcala", "Veracruz", "Yucatán", "Zacatecas",
];
export const enUnaLinea = (d) => [d.calle, d.colonia, `C.P. ${d.cp}`, d.ciudad, d.estado].join(", ");
