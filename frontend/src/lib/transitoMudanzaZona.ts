// =============================================================================
// «📦 EN TRÁNSITO» · ZONA DRAG & DROP DEL CARRITO (DOM + persistencia)
// -----------------------------------------------------------------------------
// Cablea la tarjeta «📦 En tránsito» en sus DOS hosts (panel lateral de
// escritorio y canasta al pie en celulares) con el MISMO markup y la MISMA
// lógica, sin estado duplicado: el estado real vive en lib/transitoMudanza.ts.
//
// TRES FLUJOS
//   1. ENTRADA (dropzone): cualquier objeto o caja arrastrado desde el lienzo,
//      la canasta de «Elementos por ubicar» o un visor se suelta en la zona y
//      queda retenido en el carrito. La desvinculación SÍ se persiste en ese
//      mismo gesto (lib/transitoPersistencia.ts): `parent_contenedor = null` y
//      el bulto alojado en la habitación VIRTUAL «En Tránsito», así la vista del
//      estante de origen deja de dibujarlo en el acto.
//   2. SALIDA (chips arrastrables): cada chip publica el CONTRATO ÚNICO de
//      arrastre (lib/arrastreEntidad.ts) con `origen: 'transito'`, así que lo
//      aceptan TODOS los receptores que ya existen (casilleros del Visor, grilla
//      interior del contenedor, tarjetas del lienzo, división del Espacio Final,
//      siluetas del plano padre). La reubicación la persiste cada receptor por
//      la API: acá NO se duplica ningún PUT.
//   3. BAJA AUTOMÁTICA: cuando la suelta se resuelve, el receptor emite el
//      latido `estok:espacios-cambiados`. Ese latido, sumado a la marca de que
//      hubo una suelta real del chip, saca el bulto de la lista del carrito.
//
// Auth 100% centralizada (getAuthHeaders/API_BASE_URL de services/auth): acá NO
// se define ninguna versión propia.
// =============================================================================

import { API_BASE_URL, getAuthHeaders } from '../services/auth';
import { toast } from './mapaJerarquico';
// Contrato ÚNICO del payload de arrastre (id real + tipo_entidad explícito).
import { MIME_ORIGEN, leerEntidadArrastrada, publicarArrastre } from './arrastreEntidad';
// Estado GLOBAL y PERSISTENTE del carrito (localStorage por Estok activo).
import {
  agregarATransito,
  escucharTransito,
  listarTransito,
  quitarDeTransito,
  vaciarTransito,
  type ItemTransito,
  type TipoBultoTransito,
} from './transitoMudanza';
// Render PURO de la tarjeta y de sus chips.
import { zonaTransitoHtml } from './transitoMudanzaHtml';
// PERSISTENCIA DEL ESTADO «EN TRÁNSITO»: al soltar un bulto en la zona se
// desvincula en PostgreSQL (parent_contenedor = null + habitación virtual
// «En Tránsito»), no sólo en el carrito local.
import { enviarBultoATransito } from './transitoPersistencia';
// Minifoto del objeto: foto real o ícono canónico de su categoría.
import { urlImagenObjeto, type ObjetoConImagen } from './objetos/minifotoObjeto';
// Iconografía de interfaz: rutas canónicas (WebP optimizados) en UN solo módulo.
import { ASSET_CAJA, ASSET_CONTENEDOR_GRANDE, ASSET_MUEBLE } from './assetsUi';

/** Estructura mínima del detalle de un CONTENEDOR (GET /api/contenedores/{id}/). */
type ContenedorDetalle = {
  nombre?: string | null;
  tipo?: string | null;
  foto?: string | null;
  ubicacion_nombre?: string | null;
  /** Habitación REAL que la aloja: snapshot de reconciliación del carrito. */
  ubicacion?: string | null;
  /** Contenedor padre REAL (estante/mueble/caja): snapshot de reconciliación. */
  parent_contenedor?: string | null;
};

/** Hosts activos de la tarjeta (panel lateral ⇄ canasta del pie). */
let hosts: HTMLElement[] = [];
/** Clase de realce de la dropzone mientras el bulto viaja sobre ella. */
const CLASE_DROP_ACTIVO = 'carrito-transito-drop-activo';
/** Clase del chip mientras se está arrastrando. */
const CLASE_CHIP_ARRASTRANDO = 'carrito-transito-chip-arrastrando';
/**
 * MIME PROPIO del carrito. Existe porque durante `dragover` el navegador NO
 * permite leer los datos de un `DataTransfer` (sólo sus `types`), así que la
 * dropzone necesita un tipo reconocible para RECHAZAR sus propios chips sin
 * abrir una lectura imposible. Al soltar sí se lee su valor.
 */
const MIME_TRANSITO = 'application/x-estok-transito';

// -----------------------------------------------------------------------------
// BAJA AUTOMÁTICA DEL CARRITO (suelta resuelta por un receptor real)
// -----------------------------------------------------------------------------
/** Bulto que está viajando desde el carrito hacia un destino. */
let pendiente: string | null = null;
/** ¿El gesto pendiente terminó en una suelta real (evento `drop`)? */
let huboDrop = false;
/** Red de seguridad: si ningún receptor contesta, el bulto sigue en la lista. */
let temporizadorPendiente: number | null = null;
const ESPERA_MAXIMA_MS = 12_000;

/** Marca el inicio de un arrastre desde el carrito. */
function marcarPendiente(id: string): void {
  pendiente = id;
  huboDrop = false;
  if (temporizadorPendiente !== null) window.clearTimeout(temporizadorPendiente);
  temporizadorPendiente = window.setTimeout(() => limpiarPendiente(), ESPERA_MAXIMA_MS);
}

/** Olvida el gesto en vuelo (sin tocar la lista del carrito). */
function limpiarPendiente(): void {
  pendiente = null;
  huboDrop = false;
  if (temporizadorPendiente !== null) {
    window.clearTimeout(temporizadorPendiente);
    temporizadorPendiente = null;
  }
}

/** ¿El gesto pendiente ya fue soltado en alguna zona? (captura global). */
function registrarSuelta(de: DragEvent): void {
  if (de.dataTransfer?.getData(MIME_ORIGEN) !== 'transito') return;
  huboDrop = true;
  // BAJA INMEDIATA DEL CARRITO (lista + badge): apenas termina el despacho del
  // `drop`, si algún receptor lo ACEPTO (`defaultPrevented`) la reubicación se
  // está persistiendo, así que el bulto sale YA de «En tránsito» sin esperar el
  // latido. Es el paso que deja `en_transito = false` en el estado local: el
  // receptor, en paralelo, persiste `parent_contenedor`/`contenedor` = destino.
  // Si nadie lo aceptó, el bulto sigue en el carrito: no se movió.
  const id = pendiente;
  if (!id) return;
  window.setTimeout(() => {
    if (!de.defaultPrevented) return;
    limpiarPendiente();
    salirDelCarrito(id);
  }, 0);
}

/**
 * BAJA DEL CARRITO (`en_transito = false` en el estado local del bulto).
 *
 * FUENTE ÚNICA de la salida del carrito. La usan las TRES vías que resuelven una
 * suelta: el Drop aceptado por un receptor, el latido de los receptores y la
 * reconciliación contra el padrón (`bandejaTransitoLocal.ts`). Saca el ítem de la
 * lista persistida y avisa al operador; `true` si el bulto estaba en el carrito.
 */
function salirDelCarrito(id: string): boolean {
  const item = listarTransito().find((existente) => existente.id === id) ?? null;
  if (!quitarDeTransito(id)) return false;
  toast(`✅ «${item?.nombre ?? 'Elemento'}» reubicado: salió de «📦 En tránsito».`);
  return true;
}

/**
 * CONFIRMACIÓN DE LA SUELTA: cualquier receptor que persista la reubicación
 * emite `estok:espacios-cambiados` (o `estok:objetos-cambiados`). Si el bulto
 * que estaba viajando desde el carrito llegó a ese punto, la operación se
 * resolvió y sale solo de la lista «En tránsito».
 */
function confirmarSuelta(): void {
  if (!pendiente || !huboDrop) return;
  const id = pendiente;
  limpiarPendiente();
  salirDelCarrito(id);
}

// -----------------------------------------------------------------------------
// RESOLUCIÓN DEL BULTO SOLTADO EN LA DROPZONE (nombre + minifoto desde la API)
// -----------------------------------------------------------------------------

/** Detalle legible de procedencia («de «Cocina»»), o `null` si no hay dato. */
function procedenciaDe(nombre: string | null | undefined): string | null {
  const lugar = String(nombre ?? '').trim();
  return lugar ? `de «${lugar}»` : null;
}

/** Imagen del chip de un contenedor: foto real o ícono canónico de su tipo. */
function imagenDeContenedor(contenedor: ContenedorDetalle): string {
  const foto = String(contenedor.foto ?? '').trim();
  if (foto) return foto;
  const tipo = String(contenedor.tipo ?? '').toUpperCase();
  if (tipo === 'CAJA') return ASSET_CAJA;
  if (tipo === 'MUEBLE_MOVIL') return ASSET_MUEBLE;
  return ASSET_CONTENEDOR_GRANDE;
}

/**
 * Lee el recurso recién soltado en la dropzone y arma el ítem del carrito.
 * Devuelve `null` si el id no existe, la sesión venció o la red falló.
 */
async function resolverBulto(
  id: string,
  tipoEntidad: TipoBultoTransito,
): Promise<ItemTransito | null> {
  const recurso = tipoEntidad === 'objeto' ? 'objetos' : 'contenedores';
  try {
    const res = await fetch(`${API_BASE_URL}/${recurso}/${encodeURIComponent(id)}/`, {
      headers: getAuthHeaders(),
    });
    if (res.status === 401) {
      window.location.href = '/login';
      return null;
    }
    if (!res.ok) return null;
    if (tipoEntidad === 'objeto') {
      const objeto: ObjetoConImagen = await res.json();
      return {
        id,
        tipoEntidad,
        nombre: String(objeto.nombre ?? '').trim() || 'Objeto',
        // MINIFOTO: foto real del objeto o ícono canónico de su categoría.
        img: urlImagenObjeto(objeto),
        detalle: procedenciaDe(objeto.ubicacion_nombre),
        // SNAPSHOT DE RECONCILIACIÓN: habitación + caja/mueble que lo alojaban
        // AL APARTARLO. Si el padrón después devuelve otra relación, el Drop ya
        // se resolvió y el bulto sale de «En tránsito» solo.
        snapshot: {
          ubicacion: objeto.ubicacion != null ? String(objeto.ubicacion) : null,
          padre: objeto.contenedor != null ? String(objeto.contenedor) : null,
        },
      };
    }
    const contenedor: ContenedorDetalle = await res.json();
    return {
      id,
      tipoEntidad,
      nombre: String(contenedor.nombre ?? '').trim() || 'Caja',
      img: imagenDeContenedor(contenedor),
      detalle: procedenciaDe(contenedor.ubicacion_nombre),
      // Mismo snapshot que el objeto: `parent_contenedor` + `ubicacion` reales.
      snapshot: {
        ubicacion: contenedor.ubicacion != null ? String(contenedor.ubicacion) : null,
        padre:
          contenedor.parent_contenedor != null ? String(contenedor.parent_contenedor) : null,
      },
    };
  } catch {
    return null;
  }
}

/**
 * Suelta sobre la dropzone: el bulto pasa a «En tránsito» (ESTADO ABSOLUTO).
 *
 * REGLA: el carrito NUNCA dibuja un bulto que la base sigue ubicando en su
 * estante de origen. Por eso primero se PERSISTE la desvinculación
 * (`parent_contenedor = null` + habitación VIRTUAL «En Tránsito») y recién
 * después se lo lista:
 *   · la vista del contenedor de origen deja de dibujarlo (filtro estricto
 *     `perteneceAlContenedor`),
 *   · la canasta lo muestra en «Cajas y Muebles» (padre nulo),
 *   · el chip queda en este panel hasta el Drop en el destino final.
 * Si la mutación falla el bulto NO entra al carrito: sigue donde estaba.
 */
async function apartarEnTransito(id: string, tipoEntidad: string): Promise<void> {
  if (tipoEntidad === 'espacio') {
    toast('📌 Un estante o una división es arquitectura fija: al carrito sólo viajan objetos y cajas.');
    return;
  }
  const tipo: TipoBultoTransito = tipoEntidad === 'caja' ? 'caja' : 'objeto';
  // Nombre, minifoto y procedencia ANTES de moverlo («de «Estante 1»»).
  const item = await resolverBulto(id, tipo);
  if (!item) {
    toast('❌ No se pudo leer el elemento para ponerlo «En tránsito».');
    return;
  }
  const destino = await enviarBultoATransito(id, tipo);
  if (!destino.ok) {
    toast(`❌ ${destino.mensaje}`);
    return;
  }
  // SNAPSHOT POST-TRÁNSITO: la relación que el padrón devolverá desde ahora
  // (padre nulo + habitación limbo). Sin esto la reconciliación de
  // `bandejaTransitoLocal` confundiría este tránsito con una reubicación hecha
  // por un Drop y purgaría el chip en el acto.
  const snapshot = destino.limboId
    ? { ubicacion: destino.limboId, padre: null }
    : ((await resolverBulto(id, tipo))?.snapshot ?? item.snapshot ?? null);
  // Idempotente: una entrada vieja se reemplaza para alinear su snapshot.
  if (listarTransito().some((existente) => existente.id === id)) quitarDeTransito(id);
  agregarATransito({ ...item, snapshot });
  toast(`📦 «${item.nombre}» quedó en «En tránsito». Navegá al destino y arrastralo desde la tarjeta.`);
}

// -----------------------------------------------------------------------------
// DROPZONE (entrada al carrito)
// -----------------------------------------------------------------------------

/** Conecta la zona punteada de UN host como receptora de bultos. */
function enlazarDropzone(zona: HTMLElement): void {
  zona.addEventListener('dragover', (e) => {
    const de = e as DragEvent;
    const arrastre = de.dataTransfer;
    if (!arrastre) return;
    // La zona acepta cualquier bulto MENOS los chips del propio carrito. En
    // `dragover` sólo se pueden leer los `types` (no los valores), por eso el
    // chip publica además el MIME propio del carrito.
    if (arrastre.types.includes(MIME_TRANSITO)) {
      arrastre.dropEffect = 'none';
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    arrastre.dropEffect = 'move';
    zona.classList.add(CLASE_DROP_ACTIVO);
  });
  zona.addEventListener('dragleave', () => zona.classList.remove(CLASE_DROP_ACTIVO));
  zona.addEventListener('drop', (e) => {
    const de = e as DragEvent;
    zona.classList.remove(CLASE_DROP_ACTIVO);
    // Un chip del propio carrito soltado sobre la zona no hace nada.
    if (de.dataTransfer?.getData(MIME_TRANSITO)) return;
    // El payload se lee por el contrato único (tipo_entidad + id real).
    const entidad = leerEntidadArrastrada(de);
    if (!entidad) return;
    e.preventDefault();
    e.stopPropagation();
    void apartarEnTransito(entidad.id, entidad.tipoEntidad);
  });
}

// -----------------------------------------------------------------------------
// CHIPS DEL CARRITO (salida hacia el destino)
// -----------------------------------------------------------------------------

/** Conecta UN chip como origen del arrastre hacia el lienzo/división. */
function enlazarChip(chip: HTMLElement): void {
  chip.addEventListener('dragstart', (e) => {
    const de = e as DragEvent;
    const id = chip.dataset.transitoChip ?? '';
    const tipo: TipoBultoTransito = chip.dataset.transitoTipo === 'caja' ? 'caja' : 'objeto';
    if (!id) {
      de.preventDefault();
      return;
    }
    // CONTRATO ÚNICO: id REAL + tipo_entidad + origen 'transito'. Ningún
    // ancestro arrastrable puede sobreescribirlo (stopPropagation).
    publicarArrastre(de, { id, tipoEntidad: tipo, origen: 'transito' });
    // MIME propio del carrito: permite que la dropzone rechace sus propios
    // chips durante `dragover` (los valores no son legibles en esa fase).
    de.dataTransfer?.setData(MIME_TRANSITO, id);
    chip.classList.add(CLASE_CHIP_ARRASTRANDO);
    marcarPendiente(id);
    de.stopPropagation();
  });
  chip.addEventListener('dragend', () => {
    chip.classList.remove(CLASE_CHIP_ARRASTRANDO);
    // Sin suelta real no hay reubicación: el bulto sigue en el carrito.
    if (!huboDrop) limpiarPendiente();
  });
}

// -----------------------------------------------------------------------------
// RENDER (mismo markup en TODOS los hosts)
// -----------------------------------------------------------------------------

/** Repinta la tarjeta en todos los hosts activos y vuelve a enlazar eventos. */
function render(): void {
  if (!hosts.length) return;
  const html = zonaTransitoHtml(listarTransito());
  for (const host of hosts) host.innerHTML = html;
  enlazar();
}

/** Enlaza los eventos de la tarjeta recién pintada en cada host. */
function enlazar(): void {
  for (const host of hosts) {
    const zona = host.querySelector<HTMLElement>('[data-transito-dropzone]');
    if (zona) enlazarDropzone(zona);

    host.querySelectorAll<HTMLElement>('[data-transito-chip]').forEach(enlazarChip);

    // «×» de cada chip: saca el bulto del carrito sin tocar su ubicación.
    host.querySelectorAll<HTMLElement>('[data-transito-quitar]').forEach((boton) => {
      boton.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const id = boton.dataset.transitoQuitar ?? '';
        if (!id) return;
        const item = listarTransito().find((existente) => existente.id === id) ?? null;
        if (quitarDeTransito(id)) {
          toast(`📦 «${item?.nombre ?? 'Elemento'}» salió de «En tránsito».`);
        }
      });
    });

    // «Vaciar»: sólo limpia el carrito, nunca cambia ubicaciones.
    host.querySelector<HTMLElement>('[data-transito-vaciar]')?.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      vaciarTransito();
      toast('📦 Carrito «En tránsito» vaciado. Las ubicaciones no cambiaron.');
    });
  }
}

// -----------------------------------------------------------------------------
// ENTRADA
// -----------------------------------------------------------------------------

/**
 * Inicializa el carrito «📦 En tránsito» en sus hosts (panel lateral de
 * escritorio y canasta del pie en celulares). Idempotente por llamada: el
 * markup de los hosts se reescribe entero en cada repintado.
 */
export function initTransitoMudanza(opciones: {
  /** Hosts donde se monta la tarjeta (los que existan). */
  hosts?: Array<HTMLElement | null>;
}): void {
  hosts = (opciones.hosts ?? []).filter((host): host is HTMLElement => Boolean(host));
  if (!hosts.length) return;
  // CAPTURA GLOBAL: registra que el gesto del carrito terminó en una suelta real
  // (corre ANTES que los handlers de cada receptor).
  document.addEventListener('drop', (evento) => registrarSuelta(evento as DragEvent), true);
  // BAJA AUTOMÁTICA: el latido de los receptores confirma la reubicación.
  window.addEventListener('estok:espacios-cambiados', confirmarSuelta);
  window.addEventListener('estok:objetos-cambiados', confirmarSuelta);
  // Repintado ante cualquier mutación del carrito (local, cross-tab o bfcache).
  escucharTransito(render);
  render();
}
