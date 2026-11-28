// =====================================================================
//  Edge Function «extraer-producto»
//  - accion "extraer": recibe { url } y devuelve título, precio, tienda y fotos
//  - accion "guardar-imagen": recibe { imagenUrl, referer } y la copia a Storage
//  Sin dependencias externas: se puede pegar tal cual en el editor de Supabase.
// =====================================================================

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_IMAGENES = 40;
const MAX_BYTES_IMAGEN = 8 * 1024 * 1024;

// ---------------------------------------------------------------------
//  Utilidades de parseo (funciones puras, sin APIs de Deno)
// ---------------------------------------------------------------------

export function decodificarEntidades(s: string): string {
  if (!s) return s;
  const nombradas: Record<string, string> = {
    amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", euro: "€",
    aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ",
    Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ",
    uuml: "ü", ccedil: "ç", reg: "®", trade: "™", copy: "©",
  };
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const cp = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    return nombradas[e] ?? m;
  });
}

export function atributos(etiqueta: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([^\s=\/<>"']+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(etiqueta))) {
    out[m[1].toLowerCase()] = decodificarEntidades(m[3] ?? m[4] ?? m[5] ?? "");
  }
  return out;
}

export function parsearPrecio(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null;
  let s = String(v).replace(/[^\d.,]/g, "");
  if (!s) return null;
  const ultComa = s.lastIndexOf(",");
  const ultPunto = s.lastIndexOf(".");
  if (ultComa > -1 && ultPunto > -1) {
    // El separador que aparece el último es el decimal
    if (ultComa > ultPunto) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (ultComa > -1) {
    const partes = s.split(",");
    // "1,299" o "1,299,000" son miles; "15,99" es decimal
    s = partes.length > 2 || partes[1].length === 3 ? s.replace(/,/g, "") : s.replace(",", ".");
  } else if (ultPunto > -1) {
    const partes = s.split(".");
    if (partes.length > 2 || (partes[1]?.length === 3 && partes[0] !== "0")) s = s.replace(/\./g, "");
  }
  const n = parseFloat(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

const TIENDAS: Array<[RegExp, string]> = [
  [/zara\./, "Zara"], [/(^|\.)hm\.com$|www2\.hm\.com/, "H&M"], [/pullandbear\./, "Pull&Bear"],
  [/bershka\./, "Bershka"], [/stradivarius\./, "Stradivarius"], [/massimodutti\./, "Massimo Dutti"],
  [/oysho\./, "Oysho"], [/lefties\./, "Lefties"], [/zarahome\./, "Zara Home"], [/mango\./, "Mango"],
  [/elcorteingles\./, "El Corte Inglés"], [/amazon\./, "Amazon"], [/primark\./, "Primark"],
  [/springfield\./, "Springfield"], [/cortefiel\./, "Cortefiel"], [/uniqlo\./, "Uniqlo"],
  [/decathlon\./, "Decathlon"], [/nike\./, "Nike"], [/adidas\./, "Adidas"], [/asos\./, "ASOS"],
  [/zalando\./, "Zalando"], [/ikea\./, "IKEA"], [/fnac\./, "Fnac"], [/mediamarkt\./, "MediaMarkt"],
  [/pccomponentes\./, "PcComponentes"], [/sfera\./, "Sfera"], [/scalpers/, "Scalpers"],
  [/elganso\./, "El Ganso"], [/levi\./, "Levi's"], [/newbalance\./, "New Balance"],
  [/sephora\./, "Sephora"], [/druni\./, "Druni"], [/casadellibro\./, "Casa del Libro"],
];

export function nombreTienda(urlStr: string, siteName?: string): string {
  let host = "";
  try { host = new URL(urlStr).hostname.toLowerCase().replace(/^www\d?\./, ""); } catch { return siteName || ""; }
  for (const [re, nombre] of TIENDAS) if (re.test(host)) return nombre;
  if (siteName && siteName.length <= 30) return siteName.trim();
  const base = host.split(".").slice(-2, -1)[0] || host;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

function absoluta(u: string, base: string): string | null {
  if (!u) return null;
  u = u.trim();
  if (u.startsWith("data:") || u.startsWith("blob:")) return null;
  try {
    const r = new URL(u.startsWith("//") ? "https:" + u : u, base);
    if (r.protocol !== "http:" && r.protocol !== "https:") return null;
    return r.toString();
  } catch { return null; }
}

function mayorDeSrcset(srcset: string): string | null {
  const candidatos = srcset.split(",").map((p) => {
    const [url, d] = p.trim().split(/\s+/);
    const n = d ? parseFloat(d) : 0;
    return { url, n: Number.isFinite(n) ? n : 0 };
  }).filter((c) => c.url);
  if (!candidatos.length) return null;
  candidatos.sort((a, b) => b.n - a.n);
  return candidatos[0].url;
}

const DESCARTAR = /(logo|icon|sprite|favicon|placeholder|pixel|tracking|badge|flag|payment|banner|avatar|loader|spinner|blank|transparent|1x1|rating|star)/i;

function anchoDe(u: string): number {
  try {
    const p = new URL(u);
    for (const k of ["w", "width", "imwidth", "wid", "sw", "imwidth"]) {
      const v = parseInt(p.searchParams.get(k) || "", 10);
      if (v) return v;
    }
    const m = p.pathname.match(/\/w\/(\d+)\//) || p.pathname.match(/_(\d{3,4})x/);
    if (m) return parseInt(m[1], 10);
  } catch { /* nada */ }
  return 0;
}

class ColeccionImagenes {
  private mapa = new Map<string, string>();
  private base: string;
  constructor(base: string) { this.base = base; }
  add(u: unknown) {
    if (typeof u !== "string") return;
    const abs = absoluta(u, this.base);
    if (!abs) return;
    const sinQuery = abs.split("?")[0].toLowerCase();
    if (/\.(svg|gif|ico)$/.test(sinQuery)) return;
    if (DESCARTAR.test(sinQuery)) return;
    let clave: string;
    try { const p = new URL(abs); clave = p.host + p.pathname; } catch { clave = abs; }
    const previa = this.mapa.get(clave);
    if (!previa) { this.mapa.set(clave, abs); return; }
    if (anchoDe(abs) > anchoDe(previa)) this.mapa.set(clave, abs);
  }
  addTodas(v: unknown) {
    if (!v) return;
    if (Array.isArray(v)) v.forEach((x) => this.addTodas(x));
    else if (typeof v === "string") this.add(v);
    else if (typeof v === "object") {
      const o = v as Record<string, unknown>;
      this.add((o.contentUrl ?? o.url ?? o.src) as string);
    }
  }
  lista(): string[] { return [...this.mapa.values()].slice(0, MAX_IMAGENES); }
  get tamano() { return this.mapa.size; }
}

function tipos(o: Record<string, unknown>): string[] {
  const t = o["@type"];
  return (Array.isArray(t) ? t : [t]).filter(Boolean).map((x) => String(x).toLowerCase());
}

function buscarProductos(nodo: unknown, acc: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (!nodo || typeof nodo !== "object") return acc;
  if (Array.isArray(nodo)) { nodo.forEach((n) => buscarProductos(n, acc)); return acc; }
  const o = nodo as Record<string, unknown>;
  const t = tipos(o);
  if (t.includes("product") || t.includes("productgroup") || t.includes("productmodel")) acc.push(o);
  for (const k of Object.keys(o)) {
    if (k === "hasVariant") continue; // se tratan aparte
    const v = o[k];
    if (v && typeof v === "object") buscarProductos(v, acc);
  }
  return acc;
}

function precioDeOfertas(ofertas: unknown): { precio: number | null; moneda: string | null } {
  const lista = Array.isArray(ofertas) ? ofertas : ofertas ? [ofertas] : [];
  for (const of of lista) {
    if (!of || typeof of !== "object") continue;
    const o = of as Record<string, unknown>;
    const spec = o.priceSpecification as Record<string, unknown> | undefined;
    const precio = parsearPrecio(o.price ?? o.lowPrice ?? spec?.price ?? (Array.isArray(spec) ? (spec[0] as Record<string, unknown>)?.price : undefined));
    if (precio) return { precio, moneda: (o.priceCurrency ?? spec?.priceCurrency ?? null) as string | null };
    if (o.offers) { const r = precioDeOfertas(o.offers); if (r.precio) return r; }
  }
  return { precio: null, moneda: null };
}

function limpiarTitulo(t: string, tienda: string): string {
  t = decodificarEntidades(t).replace(/\s+/g, " ").trim();
  const separadores = [" | ", " - ", " – ", " — ", " :: "];
  for (const sep of separadores) {
    const partes = t.split(sep);
    if (partes.length > 1) {
      const ult = partes[partes.length - 1].toLowerCase();
      if (tienda && (ult.includes(tienda.toLowerCase()) || /españa|spain|online|tienda|official|oficial/.test(ult))) {
        t = partes.slice(0, -1).join(sep).trim();
      }
    }
  }
  return t;
}

export interface Resultado {
  titulo: string;
  precio: number | null;
  moneda: string;
  tienda: string;
  url: string;
  imagenes: string[];
  avisos: string[];
}

export function parsearHtml(html: string, url: string): Resultado {
  const avisos: string[] = [];
  const imagenes = new ColeccionImagenes(url);

  // --- Meta etiquetas ---
  const meta: Record<string, string[]> = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = atributos(m[0]);
    const clave = (a.property || a.name || a.itemprop || "").toLowerCase();
    const valor = a.content ?? a.value;
    if (!clave || valor === undefined) continue;
    (meta[clave] ||= []).push(valor);
  }
  const m1 = (k: string) => meta[k]?.[0];

  // --- JSON-LD ---
  let ldNombre: string | undefined;
  let ldPrecio: number | null = null;
  let ldMoneda: string | null = null;
  const ldImagenes: unknown[] = [];
  for (const s of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    let txt = s[1].trim().replace(/^<!\[CDATA\[/, "").replace(/\]\]>$/, "");
    let datos: unknown;
    try { datos = JSON.parse(txt); } catch {
      try { txt = txt.replace(/[\u0000-\u001f]+/g, " "); datos = JSON.parse(txt); } catch { continue; }
    }
    for (const p of buscarProductos(datos)) {
      if (!ldNombre && typeof p.name === "string") ldNombre = p.name;
      ldImagenes.push(p.image);
      if (!ldPrecio) {
        const r = precioDeOfertas(p.offers);
        if (r.precio) { ldPrecio = r.precio; ldMoneda = r.moneda; }
      }
      const variantes = Array.isArray(p.hasVariant) ? p.hasVariant : [];
      for (const v of variantes as Record<string, unknown>[]) {
        ldImagenes.push(v?.image);
        if (!ldPrecio) {
          const r = precioDeOfertas(v?.offers);
          if (r.precio) { ldPrecio = r.precio; ldMoneda = r.moneda; }
        }
      }
    }
  }

  // --- Orden de prioridad de imágenes: JSON-LD, Open Graph, <img> ---
  ldImagenes.forEach((i) => imagenes.addTodas(i));
  for (const k of ["og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src", "image"]) {
    meta[k]?.forEach((u) => imagenes.add(u));
  }
  for (const l of html.matchAll(/<link\b[^>]*rel\s*=\s*["']?image_src["']?[^>]*>/gi)) imagenes.add(atributos(l[0]).href);

  for (const t of html.matchAll(/<(img|source)\b[^>]*>/gi)) {
    const a = atributos(t[0]);
    const srcset = a["data-srcset"] || a.srcset;
    if (srcset) { const mayor = mayorDeSrcset(srcset); if (mayor) imagenes.add(mayor); }
    for (const k of ["data-zoom-image", "data-large", "data-original", "data-src", "data-lazy-src", "src"]) {
      if (a[k]) imagenes.add(a[k]);
    }
    if (imagenes.tamano >= MAX_IMAGENES) break;
  }

  // --- Título ---
  const siteName = m1("og:site_name");
  const tienda = nombreTienda(url, siteName);
  const tituloTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const tituloBruto = ldNombre || m1("og:title") || m1("twitter:title") || tituloTag || "";
  const titulo = limpiarTitulo(tituloBruto, tienda);

  // --- Precio ---
  let precio = ldPrecio;
  let moneda = ldMoneda;
  if (!precio) {
    for (const k of ["product:price:amount", "og:price:amount", "product:sale_price:amount", "price", "twitter:data1"]) {
      const p = parsearPrecio(m1(k));
      if (p) { precio = p; moneda = m1(k.replace("amount", "currency")) || m1("pricecurrency") || null; break; }
    }
  }
  if (!precio) {
    // itemprop="price" en atributos de cualquier elemento
    const ip = html.match(/itemprop\s*=\s*["']price["'][^>]*content\s*=\s*["']([^"']+)["']/i)
      || html.match(/content\s*=\s*["']([^"']+)["'][^>]*itemprop\s*=\s*["']price["']/i);
    precio = parsearPrecio(ip?.[1]);
  }
  if (!precio) {
    const texto = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ");
    const pm = decodificarEntidades(texto).match(/(\d{1,4}(?:[.  ]\d{3})*[.,]\d{2})\s?(?:€|EUR)/);
    if (pm) { precio = parsearPrecio(pm[1]); if (precio) avisos.push("El precio se ha deducido del texto de la página: compruébalo."); }
  }

  if (!titulo) avisos.push("No se ha encontrado el nombre del producto.");
  if (!precio) avisos.push("No se ha encontrado el precio.");

  return {
    titulo,
    precio,
    moneda: (moneda || "EUR").toUpperCase(),
    tienda,
    url,
    imagenes: imagenes.lista(),
    avisos,
  };
}

// Tiendas Shopify: /products/xxx.js devuelve el producto en JSON
export function fusionarShopify(r: Resultado, prod: Record<string, unknown>): Resultado {
  const imgs = new ColeccionImagenes(r.url);
  ((prod.images as unknown[]) || []).forEach((i) => imgs.add(i as string));
  r.imagenes.forEach((i) => imgs.add(i));
  const precio = r.precio ?? (typeof prod.price === "number" ? Math.round(prod.price) / 100 : null);
  return {
    ...r,
    titulo: r.titulo || String(prod.title || ""),
    precio,
    imagenes: imgs.lista(),
    avisos: r.avisos.filter((a) => !(precio && a.includes("precio"))),
  };
}

// Zara: la misma URL con ?ajax=true suele devolver el producto en JSON
export function parsearZara(datos: Record<string, unknown>, url: string): Resultado | null {
  const producto = (datos.product ?? datos) as Record<string, unknown>;
  const detalle = producto?.detail as Record<string, unknown> | undefined;
  const colores = (detalle?.colors as Record<string, unknown>[]) || [];
  if (!producto?.name && !colores.length) return null;
  const imgs = new ColeccionImagenes(url);
  let precio: number | null = null;
  for (const c of colores) {
    if (!precio && typeof c.price === "number") precio = c.price / 100;
    for (const x of (c.xmedia as Record<string, unknown>[]) || []) {
      if (x.url && typeof x.url === "string") { imgs.add(String(x.url).replace("{width}", "750")); continue; }
      if (x.path && x.name) imgs.add(`https://static.zara.net/photos//${x.path}/w/750/${x.name}.jpg?ts=${x.timestamp ?? ""}`);
    }
  }
  return {
    titulo: String(producto.name || ""),
    precio,
    moneda: "EUR",
    tienda: "Zara",
    url,
    imagenes: imgs.lista(),
    avisos: precio ? [] : ["No se ha encontrado el precio."],
  };
}

// ---------------------------------------------------------------------
//  Red
// ---------------------------------------------------------------------

async function pedir(url: string, acepta = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8") {
  return await fetch(url, {
    headers: {
      "User-Agent": UA,
      "Accept": acepta,
      "Accept-Language": "es-ES,es;q=0.9,en;q=0.6",
      "Cache-Control": "no-cache",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(15000),
  });
}

async function extraer(urlEntrada: string): Promise<Resultado> {
  let url: URL;
  try { url = new URL(urlEntrada.trim()); } catch { throw new Error("El enlace no es válido."); }
  if (!/^https?:$/.test(url.protocol)) throw new Error("El enlace debe empezar por http o https.");

  let resultado: Resultado | null = null;
  let estado = 0;

  // Intento específico para Zara
  if (/zara\.com$/.test(url.hostname)) {
    try {
      const u = new URL(url.toString()); u.searchParams.set("ajax", "true");
      const r = await pedir(u.toString(), "application/json,text/plain,*/*");
      if (r.ok && (r.headers.get("content-type") || "").includes("json")) {
        resultado = parsearZara(await r.json(), url.toString());
      }
    } catch { /* se sigue con el método general */ }
  }

  if (!resultado || !resultado.imagenes.length) {
    const r = await pedir(url.toString());
    estado = r.status;
    const html = await r.text();
    const finalUrl = r.url || url.toString();
    const general = parsearHtml(html, finalUrl);
    resultado = resultado ? { ...general, titulo: resultado.titulo || general.titulo, precio: resultado.precio ?? general.precio } : general;

    // Shopify
    const finalU = new URL(finalUrl);
    if (/\/products\/[^/]+/.test(finalU.pathname) && (html.includes("Shopify") || html.includes("cdn.shopify.com"))) {
      try {
        const jsUrl = finalU.origin + finalU.pathname.replace(/\/$/, "").replace(/\.(js|json)$/, "") + ".js";
        const rs = await pedir(jsUrl, "application/json");
        if (rs.ok) resultado = fusionarShopify(resultado, await rs.json());
      } catch { /* sin Shopify */ }
    }
  }

  if (estado >= 400 && !resultado.imagenes.length) {
    resultado.avisos.unshift(`La tienda ha bloqueado la lectura automática (código ${estado}). Rellena los datos a mano.`);
  }
  return resultado;
}

// ---------------------------------------------------------------------
//  Guardar la foto elegida en Supabase Storage
// ---------------------------------------------------------------------

async function guardarImagen(imagenUrl: string, referer: string | undefined, supaUrl: string, servicio: string) {
  const r = await fetch(imagenUrl, {
    headers: {
      "User-Agent": UA,
      "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
      ...(referer ? { "Referer": new URL(referer).origin + "/" } : {}),
    },
    redirect: "follow",
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`No se ha podido descargar la foto (código ${r.status}).`);
  const tipo = (r.headers.get("content-type") || "").split(";")[0].trim();
  if (!tipo.startsWith("image/")) throw new Error("El enlace de la foto no es una imagen.");
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.byteLength > MAX_BYTES_IMAGEN) throw new Error("La foto pesa demasiado (máx. 8 MB).");

  const ext = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif", "image/gif": "gif" } as Record<string, string>)[tipo] || "jpg";
  const ruta = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`;
  const sub = await fetch(`${supaUrl}/storage/v1/object/regalos/${ruta}`, {
    method: "POST",
    headers: { "Authorization": `Bearer ${servicio}`, "apikey": servicio, "Content-Type": tipo, "x-upsert": "true", "Cache-Control": "max-age=31536000" },
    body: bytes,
  });
  if (!sub.ok) throw new Error(`No se ha podido guardar la foto: ${await sub.text()}`);
  return { imagenPath: ruta, imagenUrl: `${supaUrl}/storage/v1/object/public/regalos/${ruta}` };
}

// ---------------------------------------------------------------------
//  Servidor
// ---------------------------------------------------------------------

function json(cuerpo: unknown, estado = 200) {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
}

async function usuarioValido(req: Request, supaUrl: string, servicio: string): Promise<boolean> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const r = await fetch(`${supaUrl}/auth/v1/user`, { headers: { "Authorization": `Bearer ${token}`, "apikey": servicio } });
  return r.ok;
}

// deno-lint-ignore no-explicit-any
const D = (globalThis as any).Deno;
if (D?.serve) {
  D.serve(async (req: Request) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

    const supaUrl = D.env.get("SUPABASE_URL");
    const servicio = D.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!(await usuarioValido(req, supaUrl, servicio))) return json({ error: "Sesión no válida. Vuelve a entrar." }, 401);

    try {
      const cuerpo = await req.json();
      if (cuerpo.accion === "guardar-imagen") {
        return json(await guardarImagen(String(cuerpo.imagenUrl), cuerpo.referer, supaUrl, servicio));
      }
      return json(await extraer(String(cuerpo.url || "")));
    } catch (e) {
      const msg = e instanceof Error ? (e.name === "TimeoutError" ? "La tienda ha tardado demasiado en responder." : e.message) : String(e);
      return json({ error: msg }, 400);
    }
  });
}
