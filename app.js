/* =====================================================================
   Regalos en familia · lógica de la aplicación
   ===================================================================== */
(() => {
  "use strict";

  const PERSONAS = [
    { id: "mama", nombre: "Mamá", ini: "M" },
    { id: "papa", nombre: "Papá", ini: "P" },
    { id: "joaquin", nombre: "Joaquín", ini: "J" },
    { id: "lydia", nombre: "Lydia", ini: "L" },
  ];
  const P = Object.fromEntries(PERSONAS.map((p) => [p.id, p]));
  const C = window.CONFIG || {};
  const DEMO = !C.SUPABASE_URL || !C.SUPABASE_KEY;
  const LS = {
    get: (k, d = null) => { try { const v = localStorage.getItem("regalos." + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem("regalos." + k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } },
    del: (k) => { try { localStorage.removeItem("regalos." + k); } catch { /* nada */ } },
  };

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icono = (id) => `<svg><use href="#i-${id}"/></svg>`;
  const avatar = (pid, clase = "") => `<span class="avatar p-${pid} ${clase}" aria-hidden="true">${P[pid]?.ini ?? "?"}</span>`;

  function fmtPrecio(n, moneda = "EUR") {
    if (n === null || n === undefined || n === "") return "";
    try { return new Intl.NumberFormat("es-ES", { style: "currency", currency: moneda || "EUR" }).format(Number(n)); }
    catch { return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(Number(n)); }
  }
  function fmtFecha(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return "";
    return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  }
  function leerPrecio(txt) {
    if (txt === null || txt === undefined) return null;
    let s = String(txt).trim().replace(/[^\d.,]/g, "");
    if (!s) return null;
    if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
    else s = s.replace(",", ".");
    const n = parseFloat(s);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
  }
  const precioParaCampo = (n) => (n === null || n === undefined ? "" : String(n.toFixed ? n.toFixed(2) : n).replace(".", ","));
  function extraerUrl(texto) {
    const m = String(texto || "").match(/https?:\/\/[^\s<>"']+/i);
    return m ? m[0].replace(/[),.;]+$/, "") : null;
  }

  // -------------------------------------------------------------------
  //  Acceso a datos: Supabase o demostración local
  // -------------------------------------------------------------------
  function apiSupabase() {
    const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: "regalos-auth" },
    });
    async function invocar(body) {
      const { data, error } = await sb.functions.invoke("extraer-producto", { body });
      if (error) {
        let msg = "No se ha podido contactar con el servidor.";
        try { const j = await error.context.json(); if (j?.error) msg = j.error; } catch { /* nada */ }
        throw new Error(msg);
      }
      if (data?.error) throw new Error(data.error);
      return data;
    }
    const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
    return {
      async sesion() { return (await sb.auth.getSession()).data.session; },
      async entrar(pass) {
        const { error } = await sb.auth.signInWithPassword({ email: C.EMAIL_FAMILIA, password: pass });
        if (error) throw new Error(/invalid/i.test(error.message) ? "Contraseña incorrecta." : error.message);
      },
      salir: () => sb.auth.signOut(),
      listar: async () => ok(await sb.from("regalos").select("*").order("orden", { ascending: true })),
      crear: async (o) => ok(await sb.from("regalos").insert(o).select().single()),
      actualizar: async (id, c) => ok(await sb.from("regalos").update(c).eq("id", id).select().single()),
      async borrar(item) {
        ok(await sb.from("regalos").delete().eq("id", item.id));
        if (item.imagen_path) await sb.storage.from("regalos").remove([item.imagen_path]).catch(() => {});
      },
      extraer: (url) => invocar({ url }),
      guardarImagen: (imagenUrl, referer) => invocar({ accion: "guardar-imagen", imagenUrl, referer }),
      async subirImagen(blob) {
        const d = new Date();
        const ruta = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}/${crypto.randomUUID()}.jpg`;
        const { error } = await sb.storage.from("regalos").upload(ruta, blob, { contentType: blob.type || "image/jpeg", cacheControl: "31536000", upsert: false });
        if (error) throw new Error(error.message);
        return { imagenUrl: sb.storage.from("regalos").getPublicUrl(ruta).data.publicUrl, imagenPath: ruta };
      },
      async borrarImagen(ruta) { if (ruta) await sb.storage.from("regalos").remove([ruta]).catch(() => {}); },
      suscribir(cb) {
        sb.channel("regalos-cambios")
          .on("postgres_changes", { event: "*", schema: "public", table: "regalos" }, cb)
          .subscribe();
      },
    };
  }

  function prendaSvg(color, fondo = "#F1F1F1", cuello = "redondo") {
    const zip = cuello === "cremallera" ? `<path d="M100 46v40" stroke="#C9A227" stroke-width="2.5"/>` : "";
    const capucha = cuello === "capucha" ? `<path d="M74 44c0-18 52-18 52 0l-6 18H80z" fill="${color}" stroke="rgba(0,0,0,.18)"/>` : "";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 266"><rect width="200" height="266" fill="${fondo}"/>${capucha}<path d="M70 52l-34 16-18 104 22 6 14-70v108h92V108l14 70 22-6-18-104-34-16c-4 12-16 20-30 20s-26-8-30-20z" fill="${color}" stroke="rgba(0,0,0,.18)" stroke-width="1.5"/>${zip}<path d="M54 208h92" stroke="rgba(0,0,0,.15)" stroke-width="5"/></svg>`;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }

  function apiDemo() {
    const semilla = () => {
      const ahora = Date.now();
      const base = [
        ["joaquin", "Sudadera capucha estampado", 15.99, "H&M", prendaSvg("#1E2A4A", "#F1F1F1", "capucha"), "Talla M"],
        ["joaquin", "Sudadera oversize básica", 15.99, "Pull&Bear", prendaSvg("#4A4547"), ""],
        ["joaquin", "Sudadera cuello cremallera", 15.95, "Zara", prendaSvg("#4A3128", "#F4F4F4", "cremallera"), "Marrón"],
        ["joaquin", "Sudadera felpa cuello redondo", 19.99, "Bershka", prendaSvg("#6B6766", "#F3F3F3"), ""],
        ["lydia", "Jersey punto trenzado", 35.99, "Massimo Dutti", prendaSvg("#D8C7A9"), "Talla S"],
        ["lydia", "Cárdigan lana merino", 49.95, "Mango", prendaSvg("#7A2E3A"), ""],
        ["mama", "Jersey cuello alto", 29.99, "El Corte Inglés", prendaSvg("#2F4F4F"), ""],
        ["papa", "Jersey pico algodón", 25.99, "Springfield", prendaSvg("#3B5B8C"), "Talla L"],
      ];
      return base.map(([persona, titulo, precio, tienda, img, notas], i) => ({
        id: crypto.randomUUID ? crypto.randomUUID() : String(ahora + i), persona, titulo, precio, moneda: "EUR", tienda,
        url: "https://www.example.com/producto-" + i, imagen_url: img, imagen_path: null, notas,
        orden: i, reservado_por: i === 1 ? "lydia" : null, creado_por: "joaquin", creado_en: new Date(ahora - i * 3600e3).toISOString(),
      }));
    };
    let datos = LS.get("demo-datos") || semilla();
    const guardar = () => LS.set("demo-datos", datos);
    const espera = (ms) => new Promise((r) => setTimeout(r, ms));
    return {
      sesion: async () => ({ demo: true }),
      entrar: async () => {},
      salir: async () => {},
      listar: async () => { await espera(250); return datos.map((d) => ({ ...d })); },
      crear: async (o) => { const n = { id: String(Date.now()), creado_en: new Date().toISOString(), reservado_por: null, ...o }; datos.push(n); guardar(); return n; },
      actualizar: async (id, c) => { const d = datos.find((x) => x.id === id); Object.assign(d, c); guardar(); return d; },
      borrar: async (item) => { datos = datos.filter((d) => d.id !== item.id); guardar(); },
      extraer: async (url) => {
        await espera(900);
        const colores = ["#2E3A59", "#5A5A5A", "#8C6E54", "#A3A3A3", "#3F5E4E", "#7C3A3A"];
        return {
          titulo: "Jersey de punto canalé", precio: 27.99, moneda: "EUR", tienda: "Tienda de ejemplo", url,
          imagenes: colores.map((c, i) => prendaSvg(c, i % 2 ? "#EFEFEF" : "#F5F5F5", i === 2 ? "cremallera" : "redondo")),
          avisos: [],
        };
      },
      guardarImagen: async (imagenUrl) => ({ imagenUrl, imagenPath: null }),
      subirImagen: (blob) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok({ imagenUrl: r.result, imagenPath: null }); r.readAsDataURL(blob); }),
      borrarImagen: async () => {},
      suscribir: () => {},
    };
  }

  // -------------------------------------------------------------------
  //  Imágenes subidas o pegadas: se reducen a 1400 px y se pasan a JPEG
  // -------------------------------------------------------------------
  async function prepararImagen(archivo) {
    if (!archivo || !/^image\//.test(archivo.type)) throw new Error("Eso no es una imagen.");
    const url = URL.createObjectURL(archivo);
    try {
      const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => mal(new Error("No se ha podido leer la imagen.")); i.src = url; });
      const max = 1400;
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      return await new Promise((ok, mal) => c.toBlob((b) => (b ? ok(b) : mal(new Error("No se ha podido procesar la imagen."))), "image/jpeg", 0.86));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function leerPortapapeles() {
    if (!navigator.clipboard?.read) throw new Error("Tu navegador no deja pegar con este botón. Usa «Subir foto o captura» o Ctrl+V.");
    let elementos;
    try { elementos = await navigator.clipboard.read(); }
    catch { throw new Error("No se ha podido acceder al portapapeles. Copia la imagen y vuelve a intentarlo."); }
    for (const el of elementos) {
      const tipo = el.types.find((t) => t.startsWith("image/"));
      if (tipo) return new File([await el.getType(tipo)], "pegada", { type: tipo });
    }
    throw new Error("No hay ninguna imagen copiada.");
  }
  const imagenDePegado = (e) => [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith("image/"));

  // -------------------------------------------------------------------
  //  Estado
  // -------------------------------------------------------------------
  let api;
  const estado = {
    items: [],
    cargando: true,
    yo: LS.get("yo"),
    persona: LS.get("persona") || LS.get("yo") || "joaquin",
    orden: LS.get("orden") || "orden",
    min: null,
    max: null,
    tiendas: new Set(),
    vista: "listas",
    arrastrando: false,
  };
  let sortable = null;
  let recargaPendiente = null;
  let suscrito = false;

  // -------------------------------------------------------------------
  //  Utilidades de interfaz
  // -------------------------------------------------------------------
  let toastTimer;
  function toast(msg, ms = 2800) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), ms);
  }

  function modal({ titulo, cuerpo = "", acciones = [] }) {
    return new Promise((resolve) => {
      const fondo = $("#modal");
      $("#modal-titulo").textContent = titulo;
      $("#modal-cuerpo").innerHTML = cuerpo;
      const cont = $("#modal-acciones");
      cont.innerHTML = "";
      const cerrar = (v) => { fondo.hidden = true; document.removeEventListener("keydown", tecla); resolve(v); };
      const tecla = (e) => { if (e.key === "Escape") cerrar(null); };
      acciones.forEach((a) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `btn btn-md ${a.clase || "btn-ghost"}`;
        b.textContent = a.texto;
        b.addEventListener("click", async () => {
          if (!a.alPulsar) return cerrar(a.valor ?? null);
          b.classList.add("cargando");
          try { const r = await a.alPulsar(); if (r !== false) cerrar(a.valor ?? r ?? true); }
          catch (e) { toast(e.message || "Ha ocurrido un error."); }
          finally { b.classList.remove("cargando"); }
        });
        cont.appendChild(b);
      });
      fondo.onclick = (e) => { if (e.target === fondo) cerrar(null); };
      document.addEventListener("keydown", tecla);
      fondo.hidden = false;
      const primero = $("#modal-cuerpo input:not([type=file])");
      (primero || cont.lastElementChild)?.focus();
    });
  }

  function cerrarMenus(excepto) {
    $$(".menu").forEach((m) => { if (m !== excepto) { if (m.dataset.dinamico) m.remove(); else m.hidden = true; } });
  }
  document.addEventListener("click", (e) => { if (!e.target.closest(".menu, [aria-haspopup], [data-accion='menu']")) cerrarMenus(); });

  function mostrarPantalla(id) {
    ["pantalla-login", "pantalla-quien", "app"].forEach((p) => ($("#" + p).hidden = p !== id));
  }

  function mostrarVista(v) {
    estado.vista = v;
    $("#vista-listas").hidden = v !== "listas";
    $("#vista-anadir").hidden = v !== "anadir";
    $$(".nav-btn").forEach((b) => b.classList.toggle("activo", b.dataset.vista === v));
    cerrarMenus();
    window.scrollTo({ top: 0 });
    if (v === "anadir") {
      // Si el formulario está sin empezar, se propone la lista que se estaba viendo
      if (pasoActual === 1 && !$("#url-producto").value) nuevo.persona = estado.persona;
      renderSelectorPersona(); if (pasoActual === 1) setTimeout(() => $("#url-producto").focus({ preventScroll: true }), 50); }
  }

  // -------------------------------------------------------------------
  //  Acceso y «¿quién eres?»
  // -------------------------------------------------------------------
  $("#form-login").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.submitter || $("#form-login button");
    const campo = $("#login-pass").closest(".campo");
    campo.classList.remove("error");
    $("#login-error").textContent = "";
    if (!$("#login-pass").value) { campo.classList.add("error"); $("#login-error").textContent = "Escribe la contraseña."; return; }
    btn.classList.add("cargando");
    try { await api.entrar($("#login-pass").value); $("#login-pass").value = ""; continuar(); }
    catch (err) { campo.classList.add("error"); $("#login-error").textContent = err.message; }
    finally { btn.classList.remove("cargando"); }
  });

  function mostrarQuien() {
    $("#quien-grid").innerHTML = PERSONAS.map((p) => `<button class="quien-btn" data-yo="${p.id}">${avatar(p.id, "grande")}${p.nombre}</button>`).join("");
    mostrarPantalla("pantalla-quien");
  }
  $("#quien-grid").addEventListener("click", (e) => {
    const b = e.target.closest("[data-yo]");
    if (!b) return;
    estado.yo = b.dataset.yo;
    LS.set("yo", estado.yo);
    arrancarApp();
  });

  $("#btn-perfil").addEventListener("click", (e) => {
    e.stopPropagation();
    const m = $("#menu-perfil");
    cerrarMenus(m);
    m.hidden = !m.hidden;
  });
  $("#menu-perfil").addEventListener("click", async (e) => {
    const a = e.target.closest("[data-accion]")?.dataset.accion;
    $("#menu-perfil").hidden = true;
    if (a === "cambiar-persona") mostrarQuien();
    if (a === "salir") { await api.salir(); LS.del("yo"); estado.yo = null; mostrarPantalla("pantalla-login"); }
  });

  // -------------------------------------------------------------------
  //  Listas
  // -------------------------------------------------------------------
  function itemsDe(pid) { return estado.items.filter((i) => i.persona === pid); }

  function itemsVisibles() {
    let l = itemsDe(estado.persona);
    if (estado.min !== null) l = l.filter((i) => i.precio !== null && Number(i.precio) >= estado.min);
    if (estado.max !== null) l = l.filter((i) => i.precio !== null && Number(i.precio) <= estado.max);
    if (estado.tiendas.size) l = l.filter((i) => estado.tiendas.has(i.tienda || "Sin tienda"));
    const pr = (i) => (i.precio === null || i.precio === undefined ? null : Number(i.precio));
    const ordenes = {
      orden: (a, b) => a.orden - b.orden || a.creado_en.localeCompare(b.creado_en),
      "precio-asc": (a, b) => (pr(a) ?? Infinity) - (pr(b) ?? Infinity),
      "precio-desc": (a, b) => (pr(b) ?? -Infinity) - (pr(a) ?? -Infinity),
      recientes: (a, b) => b.creado_en.localeCompare(a.creado_en),
    };
    return l.slice().sort(ordenes[estado.orden] || ordenes.orden);
  }

  function renderTabs() {
    $("#personas-tabs").innerHTML = PERSONAS.map((p) => `
      <button class="persona-tab" role="tab" data-persona="${p.id}" aria-selected="${p.id === estado.persona}">
        ${avatar(p.id)}<span>${p.nombre}${p.id === estado.yo ? `<span class="tu"> (tú)</span>` : ""}</span><span class="num">${itemsDe(p.id).length}</span>
      </button>`).join("");
    const btn = $(`#personas-tabs [aria-selected="true"]`);
    btn?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function renderFiltros() {
    const tiendas = [...new Set(itemsDe(estado.persona).map((i) => i.tienda || "Sin tienda"))].sort((a, b) => a.localeCompare(b, "es"));
    [...estado.tiendas].forEach((t) => { if (!tiendas.includes(t)) estado.tiendas.delete(t); });
    $("#chips-tiendas").innerHTML = tiendas.length
      ? tiendas.map((t) => `<button class="chip" data-tienda="${esc(t)}" aria-pressed="${estado.tiendas.has(t)}">${estado.tiendas.has(t) ? icono("check") : ""}${esc(t)}</button>`).join("")
      : `<span class="ayuda">Aún no hay tiendas en esta lista.</span>`;
    const n = (estado.min !== null) + (estado.max !== null) + estado.tiendas.size;
    $("#filtros-contador").hidden = !n;
    $("#filtros-contador").textContent = n;
    $("#orden").value = estado.orden;
  }

  function htmlReserva(i) {
    if (i.persona === estado.yo) return "";
    if (i.reservado_por === estado.yo) {
      return `<span class="reserva"><span class="chip chip-estado reservado">${icono("check")}Lo regalas tú</span><button class="btn btn-ghost btn-sm" data-accion="anular">Anular</button></span>`;
    }
    if (i.reservado_por) return `<span class="reserva"><span class="chip chip-estado reservado">${avatar(i.reservado_por, "peq")}Lo regala ${esc(P[i.reservado_por]?.nombre)}</span></span>`;
    return `<span class="reserva"><button class="btn btn-secundario btn-sm" data-accion="reservar">Lo regalo yo</button></span>`;
  }

  function htmlTarjeta(i, arrastre) {
    const reservado = i.reservado_por && i.persona !== estado.yo;
    const foto = i.imagen_url
      ? `<img src="${esc(i.imagen_url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'sin-foto',innerHTML:'<svg><use href=&quot;#i-foto&quot;/></svg>'}))">`
      : `<span class="sin-foto">${icono("foto")}</span>`;
    return `
      <article class="regalo${reservado ? " reservado" : ""}" data-id="${esc(i.id)}">
        ${arrastre ? `<button class="icono-btn asa" aria-label="Arrastrar para ordenar">${icono("asa")}</button>` : ""}
        <button class="icono-btn mas" data-accion="menu" aria-label="Opciones">${icono("puntos")}</button>
        <a class="foto" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer" aria-label="Ver ${esc(i.titulo)} en la tienda">${foto}</a>
        <div class="cuerpo">
          <span class="tienda">${esc(i.tienda || "Sin tienda")}</span>
          <a class="titulo" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${esc(i.titulo)}</a>
          ${i.notas ? `<span class="notas">${esc(i.notas)}</span>` : ""}
          <div class="pie">
            ${i.precio !== null && i.precio !== undefined ? `<span class="precio">${fmtPrecio(i.precio, i.moneda)}</span>` : `<span class="precio vacio">Sin precio</span>`}
            ${htmlReserva(i)}
          </div>
        </div>
      </article>`;
  }

  function renderRejilla() {
    const rej = $("#rejilla");
    if (sortable) { sortable.destroy(); sortable = null; }
    const todos = itemsDe(estado.persona);
    const vis = itemsVisibles();
    const nombre = P[estado.persona].nombre;
    const esMia = estado.persona === estado.yo;

    if (estado.cargando) {
      rej.innerHTML = Array.from({ length: 4 }, () => `<div class="esqueleto tarjeta"></div>`).join("");
      $("#resumen-lista").textContent = "Cargando regalos…";
      $("#pista-orden").hidden = true;
      return;
    }

    const total = vis.reduce((s, i) => s + (Number(i.precio) || 0), 0);
    const reservados = vis.filter((i) => i.reservado_por).length;
    let resumen = vis.length === todos.length
      ? `<strong>${todos.length} ${todos.length === 1 ? "regalo" : "regalos"}</strong>`
      : `<strong>${vis.length} de ${todos.length}</strong> regalos`;
    if (vis.length) resumen += ` · ${fmtPrecio(total)} en total`;
    if (!esMia && reservados) resumen += ` · ${reservados} ${reservados === 1 ? "reservado" : "reservados"}`;
    $("#resumen-lista").innerHTML = todos.length ? resumen : "";

    if (!todos.length) {
      rej.innerHTML = `
        <div class="vacio-estado">
          <div class="icono">${icono("regalo")}</div>
          <h4>${esMia ? "Tu lista está vacía" : `La lista de ${esc(nombre)} está vacía`}</h4>
          <p>${esMia ? "Añade lo que te gustaría que te regalaran." : `Cuando ${esc(nombre)} añada ideas, aparecerán aquí.`}</p>
          <button class="btn btn-primario btn-md" data-accion="anadir-aqui">${icono("mas")}Añadir el primero</button>
        </div>`;
      $("#pista-orden").hidden = true;
      return;
    }
    if (!vis.length) {
      rej.innerHTML = `
        <div class="vacio-estado">
          <div class="icono">${icono("filtro")}</div>
          <h4>Ningún regalo coincide con los filtros</h4>
          <p>Prueba con otro rango de precio u otra tienda.</p>
          <button class="btn btn-secundario btn-md" data-accion="limpiar">Quitar filtros</button>
        </div>`;
      $("#pista-orden").hidden = true;
      return;
    }

    const arrastre = estado.orden === "orden" && !!window.Sortable && vis.length > 1;
    rej.innerHTML = vis.map((i) => htmlTarjeta(i, arrastre)).join("");
    $("#pista-orden").hidden = !arrastre || LS.get("pista-vista", 0) >= 3;
    if (arrastre) {
      sortable = window.Sortable.create(rej, {
        handle: ".asa",
        animation: 160,
        ghostClass: "sortable-ghost",
        chosenClass: "sortable-chosen",
        dragClass: "sortable-drag",
        forceFallback: true,
        fallbackTolerance: 4,
        scroll: true,
        bubbleScroll: true,
        onStart: () => { estado.arrastrando = true; cerrarMenus(); },
        onEnd: (ev) => { estado.arrastrando = false; if (ev.oldIndex !== ev.newIndex) guardarOrden(); },
      });
    }
  }

  function render() {
    renderTabs();
    renderFiltros();
    renderRejilla();
    const yo = estado.yo;
    $("#btn-perfil").innerHTML = yo ? avatar(yo) : "";
    $("#menu-perfil-nombre").textContent = yo ? `Estás como ${P[yo].nombre}` : "";
    $("#menu-perfil [data-accion='salir']").hidden = DEMO;
  }

  async function guardarOrden() {
    const ids = $$("#rejilla .regalo").map((e) => e.dataset.id);
    const porId = Object.fromEntries(estado.items.map((i) => [i.id, i]));
    let valores = ids.map((id) => porId[id].orden).sort((a, b) => a - b);
    if (new Set(valores).size !== valores.length) valores = valores.map((v, k) => valores[0] + k);
    const cambios = ids.map((id, k) => ({ id, orden: valores[k] })).filter((c) => porId[c.id].orden !== c.orden);
    cambios.forEach((c) => (porId[c.id].orden = c.orden));
    LS.set("pista-vista", 3);
    $("#pista-orden").hidden = true;
    try { await Promise.all(cambios.map((c) => api.actualizar(c.id, { orden: c.orden }))); }
    catch (e) { toast("No se ha podido guardar el orden: " + e.message); cargar(); }
  }

  async function cargar() {
    try {
      estado.items = (await api.listar()).map((i) => ({ ...i, precio: i.precio === null ? null : Number(i.precio) }));
      estado.cargando = false;
      if (!estado.arrastrando) render();
    } catch (e) {
      estado.cargando = false;
      render();
      toast("No se han podido cargar los regalos: " + e.message, 5000);
    }
  }
  function recargarPronto() {
    clearTimeout(recargaPendiente);
    recargaPendiente = setTimeout(() => { if (!estado.arrastrando) cargar(); else recargarPronto(); }, 400);
  }

  // Eventos de la vista de listas
  $("#personas-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-persona]");
    if (!b) return;
    estado.persona = b.dataset.persona;
    LS.set("persona", estado.persona);
    render();
  });
  $("#orden").addEventListener("change", (e) => { estado.orden = e.target.value; LS.set("orden", estado.orden); render(); });
  $("#btn-filtros").addEventListener("click", () => {
    const p = $("#panel-filtros");
    p.hidden = !p.hidden;
    $("#btn-filtros").setAttribute("aria-expanded", String(!p.hidden));
  });
  const leerFiltroPrecio = () => {
    const v = (id) => { const s = $(id).value; if (s === "") return null; const n = parseFloat(s); return Number.isFinite(n) ? n : null; };
    estado.min = v("#precio-min");
    estado.max = v("#precio-max");
    renderFiltros();
    renderRejilla();
  };
  $("#precio-min").addEventListener("input", leerFiltroPrecio);
  $("#precio-max").addEventListener("input", leerFiltroPrecio);
  $("#chips-tiendas").addEventListener("click", (e) => {
    const c = e.target.closest("[data-tienda]");
    if (!c) return;
    const t = c.dataset.tienda;
    estado.tiendas.has(t) ? estado.tiendas.delete(t) : estado.tiendas.add(t);
    renderFiltros();
    renderRejilla();
  });
  function limpiarFiltros() {
    estado.min = estado.max = null;
    estado.tiendas.clear();
    $("#precio-min").value = $("#precio-max").value = "";
    render();
  }
  $("#btn-limpiar-filtros").addEventListener("click", limpiarFiltros);

  $("#rejilla").addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-accion]");
    if (!btn) return;
    const accion = btn.dataset.accion;
    if (accion === "limpiar") return limpiarFiltros();
    if (accion === "anadir-aqui") { reiniciarAnadir(estado.persona); return mostrarVista("anadir"); }
    const tarjeta = btn.closest(".regalo");
    const item = estado.items.find((i) => i.id === tarjeta?.dataset.id);
    if (!item) return;

    if (accion === "menu") {
      e.stopPropagation();
      const previo = $(".menu[data-dinamico]", tarjeta);
      cerrarMenus();
      if (previo) return;
      const m = document.createElement("div");
      m.className = "menu";
      m.dataset.dinamico = "1";
      m.setAttribute("role", "menu");
      m.innerHTML = `
        <button role="menuitem" data-accion="abrir">${icono("externo")}Ver en la tienda</button>
        <button role="menuitem" data-accion="editar">${icono("lista")}Editar</button>
        <button role="menuitem" class="peligro" data-accion="eliminar">${icono("mas")}Eliminar</button>`;
      m.querySelector(".peligro svg").style.transform = "rotate(45deg)";
      tarjeta.appendChild(m);
      return;
    }
    cerrarMenus();
    if (accion === "abrir") window.open(item.url, "_blank", "noopener");
    if (accion === "editar") editar(item);
    if (accion === "eliminar") eliminar(item);
    if (accion === "reservar" || accion === "anular") {
      const valor = accion === "reservar" ? estado.yo : null;
      btn.classList.add("cargando");
      try {
        Object.assign(item, await api.actualizar(item.id, { reservado_por: valor }));
        renderRejilla();
        toast(valor ? `Apuntado: lo regalas tú. ${P[item.persona].nombre} no lo verá.` : "Reserva anulada.");
      } catch (err) { btn.classList.remove("cargando"); toast(err.message); }
    }
  });

  async function eliminar(item) {
    await modal({
      titulo: "¿Eliminar este regalo?",
      cuerpo: `<p>Se quitará <strong>${esc(item.titulo)}</strong> de la lista de ${esc(P[item.persona].nombre)}. No se puede deshacer.</p>`,
      acciones: [
        { texto: "Cancelar" },
        {
          texto: "Eliminar", clase: "btn-destructivo",
          alPulsar: async () => {
            await api.borrar(item);
            estado.items = estado.items.filter((i) => i.id !== item.id);
            render();
            toast("Regalo eliminado.");
          },
        },
      ],
    });
  }

  async function editar(item) {
    const opciones = PERSONAS.map((p) => `<option value="${p.id}" ${p.id === item.persona ? "selected" : ""}>${p.nombre}</option>`).join("");
    let fotoNueva = null;
    const miniatura = (src) => (src ? `<img src="${esc(src)}" alt="" referrerpolicy="no-referrer">` : icono("foto"));
    const promesa = modal({
      titulo: "Editar regalo",
      cuerpo: `
        <div class="editar-foto">
          <span class="miniatura" id="e-miniatura">${miniatura(item.imagen_url)}</span>
          <div class="botones">
            <label class="btn btn-secundario btn-sm" role="button" tabindex="0">${icono("foto")}Cambiar foto<input type="file" accept="image/*" id="e-archivo" hidden></label>
            <button type="button" class="btn btn-ghost btn-sm" id="e-pegar">${icono("pegar")}Pegar</button>
          </div>
        </div>
        <label class="campo"><span class="etiqueta">Nombre del producto</span><input id="e-titulo" type="text" maxlength="200" value="${esc(item.titulo)}"><span class="ayuda"></span></label>
        <div class="fila-2">
          <label class="campo campo-euro"><span class="etiqueta">Precio</span><input id="e-precio" type="text" inputmode="decimal" value="${esc(precioParaCampo(item.precio))}"><span class="sufijo">€</span></label>
          <label class="campo"><span class="etiqueta">Tienda</span><input id="e-tienda" type="text" maxlength="60" value="${esc(item.tienda || "")}"></label>
        </div>
        <label class="campo"><span class="etiqueta">Notas (talla, color…)</span><input id="e-notas" type="text" maxlength="200" value="${esc(item.notas || "")}"></label>
        <label class="campo"><span class="etiqueta">Lista</span><span class="select-wrap"><select id="e-persona">${opciones}</select></span></label>
        <p class="ayuda">Añadido por ${esc(P[item.creado_por]?.nombre || "—")} el ${fmtFecha(item.creado_en)}.</p>`,
      acciones: [
        { texto: "Cancelar" },
        {
          texto: "Guardar cambios", clase: "btn-primario",
          alPulsar: async () => {
            const titulo = $("#e-titulo").value.trim();
            const precio = leerPrecio($("#e-precio").value);
            if (!titulo) { $("#e-titulo").closest(".campo").classList.add("error"); $("#e-titulo").nextElementSibling.textContent = "El nombre es obligatorio."; return false; }
            if (Number.isNaN(precio)) { toast("El precio no es válido."); return false; }
            const persona = $("#e-persona").value;
            const cambios = { titulo, precio, tienda: $("#e-tienda").value.trim() || null, notas: $("#e-notas").value.trim() || null, persona };
            const rutaAnterior = item.imagen_path;
            if (fotoNueva) {
              const r = await api.subirImagen(fotoNueva);
              cambios.imagen_url = r.imagenUrl;
              cambios.imagen_path = r.imagenPath;
            }
            if (persona !== item.persona) {
              cambios.orden = Math.max(0, ...itemsDe(persona).map((i) => i.orden)) + 1;
              cambios.reservado_por = null;
            }
            Object.assign(item, await api.actualizar(item.id, cambios));
            if (fotoNueva && rutaAnterior) api.borrarImagen(rutaAnterior);
            render();
            toast("Cambios guardados.");
          },
        },
      ],
    });
    const ponerFoto = async (archivo) => {
      try {
        fotoNueva = await prepararImagen(archivo);
        const u = URL.createObjectURL(fotoNueva);
        $("#e-miniatura").innerHTML = miniatura(u);
      } catch (err) { toast(err.message, 4000); }
    };
    $("#e-archivo").addEventListener("change", (e) => { const f = e.target.files?.[0]; if (f) ponerFoto(f); });
    $("#e-pegar").addEventListener("click", async () => { try { ponerFoto(await leerPortapapeles()); } catch (err) { toast(err.message, 4500); } });
    const alPegar = (e) => { const f = imagenDePegado(e); if (f) { e.preventDefault(); ponerFoto(f); } };
    document.addEventListener("paste", alPegar);
    await promesa;
    document.removeEventListener("paste", alPegar);
  }

  // -------------------------------------------------------------------
  //  Añadir regalo
  // -------------------------------------------------------------------
  let pasoActual = 1;
  const nuevo = { persona: null, url: "", datos: null, imagenes: [], foto: null, manual: false, fotoLocal: null, fotoBlob: null };

  function irAPaso(n) {
    pasoActual = n;
    [1, 2, 3].forEach((k) => ($(`#paso-${k}`).hidden = k !== n));
    $$("#progreso li").forEach((li, k) => {
      li.classList.toggle("activo", k + 1 === n);
      li.classList.toggle("hecho", k + 1 < n);
    });
    if (n === 2) renderFotos();
    if (n === 3) prepararPaso3();
    window.scrollTo({ top: 0 });
  }

  function renderSelectorPersona() {
    if (!nuevo.persona) nuevo.persona = estado.persona;
    $("#selector-persona").innerHTML = PERSONAS.map((p) => `
      <button type="button" class="persona-opcion" role="radio" data-persona="${p.id}" aria-checked="${p.id === nuevo.persona}">
        ${avatar(p.id)}<span>${p.nombre}</span>
      </button>`).join("");
  }
  $("#selector-persona").addEventListener("click", (e) => {
    const b = e.target.closest("[data-persona]");
    if (!b) return;
    nuevo.persona = b.dataset.persona;
    renderSelectorPersona();
  });

  function reiniciarAnadir(persona) {
    if (nuevo.fotoLocal) URL.revokeObjectURL(nuevo.fotoLocal);
    Object.assign(nuevo, { persona: persona || estado.persona, url: "", datos: null, imagenes: [], foto: null, manual: false, fotoLocal: null, fotoBlob: null });
    $("#url-producto").value = "";
    $("#url-foto-manual").value = "";
    ["f-titulo", "f-precio", "f-tienda", "f-notas", "f-url"].forEach((id) => ($("#" + id).value = ""));
    $$(".campo.error").forEach((c) => c.classList.remove("error"));
    $("#url-ayuda").textContent = "Copia el enlace desde la web o la app de la tienda y pégalo aquí.";
    $(".enlace-foto").open = false;
    renderSelectorPersona();
    irAPaso(1);
  }

  function errorCampo(input, msg) {
    const c = input.closest(".campo");
    c.classList.add("error");
    const ayuda = c.querySelector(".ayuda");
    if (ayuda) ayuda.textContent = msg;
    input.focus();
  }

  $("#url-producto").addEventListener("input", () => {
    $("#url-producto").closest(".campo").classList.remove("error");
    $("#url-ayuda").textContent = "Copia el enlace desde la web o la app de la tienda y pégalo aquí.";
  });

  $("#paso-1").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $("#url-producto");
    const url = extraerUrl(input.value);
    if (!url) return errorCampo(input, "Pega un enlace que empiece por https://");
    input.value = url;
    nuevo.url = url;
    nuevo.manual = false;
    const btn = $("#btn-buscar");
    btn.classList.add("cargando");
    try {
      nuevo.datos = await api.extraer(url);
      nuevo.imagenes = nuevo.datos.imagenes || [];
      nuevo.foto = nuevo.imagenes.length === 1 ? nuevo.imagenes[0] : null;
      irAPaso(2);
    } catch (err) {
      errorCampo(input, `${err.message} Puedes usar «Rellenar a mano».`);
    } finally {
      btn.classList.remove("cargando");
    }
  });

  $("#btn-manual").addEventListener("click", () => {
    nuevo.manual = true;
    nuevo.url = extraerUrl($("#url-producto").value) || "";
    nuevo.datos = { titulo: "", precio: null, tienda: "", avisos: [] };
    nuevo.imagenes = [];
    nuevo.foto = null;
    irAPaso(2);
  });

  function renderFotos() {
    const cont = $("#fotos");
    const imgs = nuevo.foto && !nuevo.imagenes.includes(nuevo.foto) ? [nuevo.foto, ...nuevo.imagenes] : nuevo.imagenes;
    if (!imgs.length) {
      cont.innerHTML = "";
      $("#fotos-texto").textContent = nuevo.manual
        ? "Pega el enlace de una foto o continúa sin foto."
        : "No se ha encontrado ninguna foto en la página. Puedes pegar el enlace de una o continuar sin foto.";
      $(".enlace-foto").open = true;
    } else {
      const deTienda = imgs.filter((u) => u !== nuevo.fotoLocal).length;
      $("#fotos-texto").textContent = !deTienda
        ? "Esta es la foto que has añadido."
        : `${deTienda === 1 ? "Se ha encontrado 1 foto" : `Se han encontrado ${deTienda} fotos`}${nuevo.fotoLocal ? ", más la que has añadido" : ""}. Toca la que quieras guardar.`;
      cont.innerHTML = imgs.map((u, k) => `
        <button type="button" class="foto-opcion" role="radio" aria-checked="${u === nuevo.foto}" data-k="${k}" aria-label="Foto ${k + 1}">
          <img src="${esc(u)}" alt="" loading="lazy" referrerpolicy="no-referrer">
          <span class="marca">${icono("check")}</span>
        </button>`).join("");
      $$(".foto-opcion img", cont).forEach((img) => {
        img.addEventListener("error", () => {
          img.closest(".foto-opcion").classList.add("rota");
          if ($$(".foto-opcion:not(.rota)", cont).length === 0) {
            $("#fotos-texto").textContent = "La tienda no deja previsualizar sus fotos aquí. Pega el enlace de una o continúa sin foto.";
            $(".enlace-foto").open = true;
          }
        });
      });
      cont.dataset.lista = JSON.stringify(imgs);
    }
    actualizarBotonPaso3();
  }
  function actualizarBotonPaso3() {
    const visibles = $$("#fotos .foto-opcion:not(.rota)").length;
    const b = $("#btn-paso3");
    b.disabled = !!visibles && !nuevo.foto;
    b.textContent = nuevo.foto ? "Continuar" : visibles ? "Elige una foto" : "Continuar sin foto";
  }
  $("#fotos").addEventListener("click", (e) => {
    const b = e.target.closest(".foto-opcion");
    if (!b) return;
    const lista = JSON.parse($("#fotos").dataset.lista || "[]");
    nuevo.foto = lista[+b.dataset.k];
    $$("#fotos .foto-opcion").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    actualizarBotonPaso3();
  });
  async function usarArchivo(archivo) {
    try {
      const blob = await prepararImagen(archivo);
      if (nuevo.fotoLocal) URL.revokeObjectURL(nuevo.fotoLocal);
      nuevo.fotoBlob = blob;
      nuevo.fotoLocal = URL.createObjectURL(blob);
      nuevo.foto = nuevo.fotoLocal;
      $(".enlace-foto").open = false;
      renderFotos();
      toast("Foto añadida y seleccionada.");
    } catch (err) { toast(err.message, 4000); }
  }
  $("#input-archivo").addEventListener("change", (e) => { const f = e.target.files?.[0]; if (f) usarArchivo(f); e.target.value = ""; });
  $(".otra-foto label.btn").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("#input-archivo").click(); } });
  $("#btn-pegar").addEventListener("click", async () => {
    try { usarArchivo(await leerPortapapeles()); } catch (err) { toast(err.message, 4500); }
  });
  document.addEventListener("paste", (e) => {
    if (!$("#modal").hidden || estado.vista !== "anadir" || pasoActual !== 2) return;
    const f = imagenDePegado(e);
    if (f) { e.preventDefault(); usarArchivo(f); }
  });
  // Arrastrar una imagen desde el ordenador al recuadro
  const zona = $(".otra-foto");
  ["dragenter", "dragover"].forEach((t) => zona.addEventListener(t, (e) => { e.preventDefault(); zona.classList.add("soltando"); }));
  ["dragleave", "drop"].forEach((t) => zona.addEventListener(t, () => zona.classList.remove("soltando")));
  zona.addEventListener("drop", (e) => { e.preventDefault(); const f = [...(e.dataTransfer?.files || [])].find((x) => x.type.startsWith("image/")); if (f) usarArchivo(f); });

  $("#btn-usar-foto").addEventListener("click", () => {
    const input = $("#url-foto-manual");
    const u = extraerUrl(input.value);
    if (!u) return errorCampo(input, "Pega un enlace de imagen válido.");
    input.closest(".campo").classList.remove("error");
    nuevo.foto = u;
    input.value = "";
    $(".enlace-foto").open = false;
    renderFotos();
  });
  $("#btn-paso3").addEventListener("click", () => irAPaso(3));
  $$("[data-ir]").forEach((b) => b.addEventListener("click", () => irAPaso(+b.dataset.ir)));

  function prepararPaso3() {
    const d = nuevo.datos || {};
    if (!$("#f-titulo").value) $("#f-titulo").value = d.titulo || "";
    if (!$("#f-precio").value) $("#f-precio").value = precioParaCampo(d.precio);
    if (!$("#f-tienda").value) $("#f-tienda").value = d.tienda || "";
    $("#campo-url-manual").hidden = !nuevo.manual;
    if (nuevo.manual && !$("#f-url").value) $("#f-url").value = nuevo.url;
    $("#previa-foto").innerHTML = nuevo.foto ? `<img src="${esc(nuevo.foto)}" alt="" referrerpolicy="no-referrer">` : icono("foto");
    $("#meta-para").innerHTML = `${avatar(nuevo.persona, "peq")} Se añadirá a la lista de ${esc(P[nuevo.persona].nombre)}`;
    $("#avisos").innerHTML = (d.avisos || []).map((a) => `<div class="banner banner-aviso" style="margin:0">${esc(a)}</div>`).join("");
  }

  $("#paso-3").addEventListener("submit", async (e) => {
    e.preventDefault();
    $$("#paso-3 .campo.error").forEach((c) => c.classList.remove("error"));
    const titulo = $("#f-titulo").value.trim();
    if (!titulo) return errorCampo($("#f-titulo"), "Escribe el nombre del producto.");
    const precio = leerPrecio($("#f-precio").value);
    if (Number.isNaN(precio)) return errorCampo($("#f-precio"), "Precio no válido.");
    const url = nuevo.manual ? extraerUrl($("#f-url").value) : nuevo.url;
    if (!url) return errorCampo($("#f-url"), "Pega el enlace del producto.");

    const btn = $("#btn-guardar");
    btn.classList.add("cargando");
    try {
      let imagen_url = null;
      let imagen_path = null;
      if (nuevo.foto && nuevo.foto === nuevo.fotoLocal) {
        const r = await api.subirImagen(nuevo.fotoBlob);
        imagen_url = r.imagenUrl;
        imagen_path = r.imagenPath;
      } else if (nuevo.foto) {
        try {
          const r = await api.guardarImagen(nuevo.foto, url);
          imagen_url = r.imagenUrl;
          imagen_path = r.imagenPath;
        } catch (err) {
          // Si la tienda no deja descargar la foto, se guarda el enlace original
          imagen_url = nuevo.foto;
          console.warn("Foto no copiada:", err);
        }
      }
      const persona = nuevo.persona;
      const orden = Math.max(-1, ...itemsDe(persona).map((i) => i.orden)) + 1;
      const creado = await api.crear({
        persona, titulo, precio, moneda: nuevo.datos?.moneda || "EUR",
        tienda: $("#f-tienda").value.trim() || null, url, imagen_url, imagen_path,
        notas: $("#f-notas").value.trim() || null, orden, creado_por: estado.yo,
      });
      if (!estado.items.some((i) => i.id === creado.id)) estado.items.push({ ...creado, precio: creado.precio === null ? null : Number(creado.precio) });
      estado.persona = persona;
      LS.set("persona", persona);
      reiniciarAnadir(persona);
      mostrarVista("listas");
      render();
      toast(`Añadido a la lista de ${P[persona].nombre}.`);
    } catch (err) {
      toast("No se ha podido guardar: " + err.message, 5000);
    } finally {
      btn.classList.remove("cargando");
    }
  });

  // -------------------------------------------------------------------
  //  Navegación y arranque
  // -------------------------------------------------------------------
  $$("[data-vista]").forEach((b) => b.addEventListener("click", () => mostrarVista(b.dataset.vista)));

  function enlaceCompartido() {
    const q = new URLSearchParams(location.search);
    const url = extraerUrl(q.get("url")) || extraerUrl(q.get("text")) || extraerUrl(q.get("title"));
    if (url) history.replaceState(null, "", location.pathname);
    return url;
  }

  function arrancarApp() {
    mostrarPantalla("app");
    $("#banner-demo").hidden = !DEMO;
    render();
    cargar();
    if (!suscrito) {
      suscrito = true;
      api.suscribir(recargarPronto);
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") recargarPronto(); });
    }
    const compartido = enlaceCompartido();
    if (compartido) {
      reiniciarAnadir(estado.yo);
      $("#url-producto").value = compartido;
      mostrarVista("anadir");
    } else if (location.hash === "#anadir") {
      mostrarVista("anadir");
    }
  }

  function continuar() {
    if (!estado.yo || !P[estado.yo]) mostrarQuien();
    else arrancarApp();
  }

  async function iniciar() {
    if (!DEMO && !window.supabase) {
      document.body.innerHTML = `<div class="pantalla-centrada"><div class="banner banner-error">No se ha podido cargar la librería de Supabase (vendor/supabase.js).</div></div>`;
      return;
    }
    api = DEMO ? apiDemo() : apiSupabase();
    reiniciarAnadir();
    try {
      const s = await api.sesion();
      if (!s) mostrarPantalla("pantalla-login");
      else continuar();
    } catch {
      mostrarPantalla("pantalla-login");
    }
  }

  iniciar();
})();
