// =============================================================================
// SELECTOR DE UBICACIÓN POR MINIMAPAS INTERACTIVOS (página "Nuevo Objeto")
// -----------------------------------------------------------------------------
// Reemplaza por completo la vieja navegación en árbol estilo carpetas: el
// usuario elige DÓNDE va el objeto navegando visualmente las SILUETAS ELÁSTICAS
// de las plantas, las habitaciones y los contenedores, resaltados en NARANJA.
//
// Recorrido de PROFUNDIDAD LIBRE (sin max depth):
//   🏠 Estok (plantas) → 🚪 habitación → 🗄️ mueble → 📦 espacio → 🗂️ estante →
//   🧰 caja … hasta el último nivel real que exista.
// Cada nivel escribe la selección en los inputs ocultos del formulario
// (`ubicacion` / `contenedor`), que viajan al backend sin cambios de API.
//
// REPARTO DE RESPONSABILIDADES (cada archivo bajo el límite de modularidad):
//   · selectorMinimapaUbicacionEstado.ts → estado + derivaciones del árbol,
//   · selectorMinimapaCarga.ts          → fetch íntegro del Estok activo,
//   · selectorMinimapaNiveles.ts        → transiciones de nivel (entrar/volver),
//   · selectorMinimapaNuevoObjetoRender.ts → dibujo del plano y la miga,
//   · selectorMinimapaNivelLista.ts     → lista táctica del nivel (móvil),
//   · ESTE archivo                      → eventos, inputs ocultos y API pública.
//
// Auth multi-tenant: centralizada (lib/api.ts usa getAuthHeaders con el JWT y
// el header X-Estok-Id). Este módulo NUNCA define headers propios.
// =============================================================================

// Acceso al DOM: helper ÚNICO del frontend (lib/dom.ts), sin copias locales.
import { el } from './dom';
// Carga del árbol espacial del Estok activo (una pasada por recurso).
import { cargarDatos } from './selectorMinimapaCarga';
// Selección del espacio virtual «En Tránsito» (tarjeta externa al plano).
import { seleccionarTransito } from './selectorMinimapaTransito';
// Transiciones de nivel con PROFUNDIDAD LIBRE (patrón puente, sin ciclos).
import {
  abrirInteriorContenedor,
  irANivel,
  limpiarDescendencia,
  seleccionarAmbiente,
  seleccionarContenedor,
  volverNivel,
} from './selectorMinimapaNiveles';
import type { PuenteNiveles } from './selectorMinimapaNiveles';
// Estado, IDs del DOM y derivaciones: fuente ÚNICA compartida con el render.
import {
  estado,
  IDS,
  ubicacionHeredadaDeContenedor,
  tieneInterior,
} from './selectorMinimapaUbicacionEstado';
import { render } from './selectorMinimapaNuevoObjetoRender';
// Caja/contenedor de destino elegido en el desplegable (política en su módulo).
import { seleccionarCajaDestino } from './selectorMinimapaContenedorDestino';
import type { ContenedorMinimapa } from './selectorMinimapaUbicacionEstado';

export type { ContenedorMinimapa, EstadoSelector } from './selectorMinimapaUbicacionEstado';



// =============================================================================
// CARGA DE DATOS → lib/selectorMinimapaCarga.ts
// -----------------------------------------------------------------------------
// El fetch íntegro del Estok activo (estoks + ubicaciones + contenedores +
// limbo) se extrajo a su propio módulo para mantener este archivo dentro del
// límite de modularidad del proyecto. `cargarDatos()` se importa arriba.
// =============================================================================

// =============================================================================
// SELECCIÓN → INPUTS OCULTOS DEL FORMULARIO
// =============================================================================

/**
 * UBICACIÓN (habitación) QUE ALOJA A UN CONTENEDOR
 *
 * POR QUÉ EXISTE (fix «contenedor ausente»): el payload del objeto debe viajar
 * SIEMPRE con `ubicacion` y `contenedor`. Si el usuario entra directo al nivel
 * de un contenedor anidado —o la restauración desde los inputs ocultos deja
 * `habitacionId` en null— el objeto se guardaba con la ubicación vacía y el
 * árbol de /objetos lo mostraba como huérfano.
 *
 * La cadena de ancestros (guarda anti-ciclos incluida) vive en el módulo de
 * estado (`ubicacionHeredadaDeContenedor`): acá NO se duplica el recorrido de
 * `parent_contenedor`.
 */
function ubicacionDeContenedor(contenedorId: string): string {
  // La cadena de ancestros (guarda anti-ciclos incluida) vive en el módulo de
  // estado: acá NO se duplica el recorrido de `parent_contenedor`.
  return ubicacionHeredadaDeContenedor(contenedorId) || '';
}

/** Escribe la selección en los inputs `ubicacion` / `contenedor` del form. */
function escribirSeleccion(): void {
  const inputUbicacion = el(IDS.inputUbicacion) as HTMLInputElement | null;
  const inputContenedor = el(IDS.inputContenedor) as HTMLInputElement | null;

  // El contenedor ELEGIDO es siempre el más específico, sin importar el nivel:
  // mueble, espacio, estante o caja a cualquier profundidad de la jerarquía.
  const contenedorId = estado.contenedorId || '';

  // «En tránsito» es una Ubicación REAL (el limbo del inquilinato): el FK del
  // objeto viaja con su UUID, pero la pieza NO ocupa ningún cuarto del plano.
  // Fuera de ese caso, la ubicación SIEMPRE se completa: si falta el cuarto
  // activo se deriva del contenedor elegido (nunca se envía sólo el contenedor).
  const ubicacionSeleccionada =
    estado.enTransito && estado.limbo
      ? String(estado.limbo.id)
      : estado.habitacionId || ubicacionDeContenedor(contenedorId);

  if (inputUbicacion) inputUbicacion.value = ubicacionSeleccionada;
  if (inputContenedor) inputContenedor.value = contenedorId;

  inputUbicacion?.dispatchEvent(new Event('change', { bubbles: true }));
  inputContenedor?.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * PUENTE HACIA EL NÚCLEO DE TRANSICIONES DE NIVEL
 * (lib/selectorMinimapaNiveles.ts): le pasa la escritura de los inputs ocultos y
 * el repintado del plano, así ese módulo no importa el render (sin ciclos).
 */
const puente: PuenteNiveles = { escribirSeleccion, render };

// =============================================================================
// INTERACCIÓN
// =============================================================================

/**
 * Resuelve el clic sobre un SECTOR del plano a escala: el `data-sector-id` es el
 * ID real del espacio (Ubicación o Contenedor), así que el nivel se ubica por
 * IDENTIDAD y no por posición. Los espacios FUSIONADOS («Pasillo Escalera»)
 * viajan con el id de su primer miembro: el ambiente continuo se comporta como
 * una sola unidad, igual que en el lienzo grande.
 *
 * TOQUE SOBRE UN CONTENEDOR (móvil incluido): primero queda SELECCIONADO como
 * destino (los inputs del formulario se escriben en el acto) y, si tiene
 * divisiones internas, además se abre su interior — así un «Ropero Empotrado ➔
 * Espacio 4 ➔ Estante 1» se recorre entero, sin tope de profundidad. La acción
 * explícita «▶ Abrir interior» de la lista del nivel hace lo mismo sin depender
 * de la precisión del toque sobre la silueta.
 */
function manejarClickSector(id: string): void {
  if (!id) return;

  // AMBIENTE: abre su plano de contenedores raíz (nivel 2).
  if (seleccionarAmbiente(id, puente)) return;

  // CONTENEDOR: selecciona y, si tiene interior, abre un nivel más.
  if (estado.contenedores.some((c) => String(c.id) === String(id))) {
    seleccionarContenedor(String(id), tieneInterior(String(id)), puente);
  }
}

function manejarClick(evento: Event): void {
  const destino = (evento.target as HTMLElement | null) ?? null;

  // CLIC SOBRE EL PLANO A ESCALA: cada silueta del nivel viaja en un
  // `<g data-sector-id>` (componente global MinimapaRuta formato `plano`), así
  // que el clic sobre un ambiente real desciende un nivel.
  const sector = destino?.closest<HTMLElement>('[data-sector-id]');
  if (sector) {
    manejarClickSector(sector.dataset.sectorId || '');
    return;
  }

  const objetivo = destino?.closest<HTMLElement>('[data-accion], [data-nivel]');
  if (!objetivo) return;

  const accion = objetivo.dataset.accion;
  if (accion === 'transito') {
    // TARJETA EXTERNA «En tránsito»: el objeto viaja con la mudanza sin ocupar
    // un cuarto. Se selecciona el limbo del Estok y se sale del plano.
    void seleccionarTransito(escribirSeleccion, render);
    return;
  }
  // LISTA DEL NIVEL · ACCIÓN EXPLÍCITA «Seleccionar»: fija el destino sin abrir
  // su interior (el toque sobre la silueta hace lo mismo cuando no hay más
  // niveles que recorrer).
  if (accion === 'seleccionar-contenedor') {
    const id = objetivo.dataset.id || '';
    if (id) seleccionarContenedor(id, false, puente);
    return;
  }
  // LISTA DEL NIVEL · ACCIÓN EXPLÍCITA «▶ Abrir interior»: desciende un nivel
  // dentro del contenedor, a cualquier profundidad.
  if (accion === 'abrir-contenedor') {
    const id = objetivo.dataset.id || '';
    if (id) abrirInteriorContenedor(id, puente);
    return;
  }
  if (accion === 'volver') {
    volverNivel(puente);
    return;
  }
  if (accion === 'limpiar') {
    // Quitar ubicación: el plano vuelve al nivel de habitaciones de la planta.
    limpiarDescendencia(0);
    irANivel(1, puente);
  }
}

/**
 * Cambio de PLANTA en Modo Casa (varias plantas reales): el `<select>` nativo de
 * la cabecera dispara `change`, no `click`. El `value` es la FILA de la planta
 * (clave canónica del lienzo central): se limpia la descendencia y el mismo plano
 * elástico se repinta al instante con los ambientes de la planta elegida.
 */
function manejarCambio(evento: Event): void {
  const objetivo = evento.target as HTMLElement | null;
  // SELECTOR DESPLEGABLE DE CAJA / CONTENEDOR DE DESTINO: elige directamente
  // una caja del Estok activo (aunque no esté en un espacio físico fijo) sin
  // recorrer el plano. Escribe los MISMOS inputs ocultos que la navegación.
  const directo = objetivo?.closest<HTMLSelectElement>(
    'select[data-accion="contenedor-directo"]',
  );
  if (directo) {
    seleccionarCajaDestino(directo.value, {
      seleccionarContenedor: (cajaId) => seleccionarEspacioMinimapa('contenedor', cajaId),
      sincronizar: () => {
        escribirSeleccion();
        render();
      },
    });
    return;
  }
  const select = objetivo?.closest<HTMLSelectElement>('select[data-accion="planta"]');
  if (!select) return;
  const fila = Math.floor(Number(select.value));
  estado.planta = String(Number.isFinite(fila) && fila > 0 ? fila : 1);
  // Cambiar de planta es sólo una acción de NAVEGACIÓN: no debe borrar la
  // declaración «En tránsito» (el objeto sigue sin ubicación física).
  const estabaEnTransito = estado.enTransito;
  limpiarDescendencia(1);
  estado.enTransito = estabaEnTransito;
  irANivel(1, puente);
}

// =============================================================================
// API PÚBLICA
// =============================================================================

/**
 * Arranca el selector sobre la RAÍZ del componente (idempotente).
 *
 * La delegación se registra en la raíz —no en el host del plano— porque el nivel
 * visible reparte su contenido en TRES hosts (cabecera, plano y pie) y los tres
 * cambian de `innerHTML` en cada transición. Se escuchan `click` (plano y
 * botones) y `change` (el `<select>` nativo de planta en Modo Casa).
 */
export function iniciarSelectorMinimapaUbicacion(): void {
  const raiz = el(IDS.raiz) || el(IDS.lienzo);
  if (!raiz || raiz.dataset.activo === 'true') return;
  raiz.dataset.activo = 'true';
  raiz.addEventListener('click', manejarClick);
  raiz.addEventListener('change', manejarCambio);
  // PRIMER PINTADO INMEDIATO: el lienzo muestra el spinner de carga (estado
  // `cargando`) hasta que llega el árbol real del Estok. Nunca un plano genérico.
  render();
  void cargarDatos().then(() => {
    restaurarSeleccionDesdeInputs();
    render();
  });
}

/**
 * Restaura la selección que la página ya tenía en los inputs ocultos (los
 * persiste en sessionStorage y los rellena al volver de un refresco).
 */
function restaurarSeleccionDesdeInputs(): void {
  const ubicacionId = (el(IDS.inputUbicacion) as HTMLInputElement | null)?.value || '';
  const contenedorId = (el(IDS.inputContenedor) as HTMLInputElement | null)?.value || '';
  if (ubicacionId) seleccionarEspacioMinimapa('ubicacion', ubicacionId);
  if (contenedorId) seleccionarEspacioMinimapa('contenedor', contenedorId);
}

/** Recarga los espacios del Estok (tras crear una ubicación o un contenedor). */
export async function refrescarSelectorMinimapaUbicacion(): Promise<void> {
  await cargarDatos();
  render();
}

/**
 * Selección vigente del mapa: los MISMOS valores que viajan en el formulario
 * (los inputs ocultos `ubicacion` / `contenedor` que escribe cada click), con
 * `null` explícito cuando el usuario quitó la ubicación. Así el payload puede
 * desasignar el objeto (los FK del modelo son null=True) en vez de omitir el
 * campo y dejar la ubicación vieja.
 */
export function obtenerSeleccionMinimapa(): { ubicacion: string | null; contenedor: string | null } {
  const valor = (id: string): string | null =>
    (el(id) as HTMLInputElement | null)?.value || null;
  return {
    ubicacion: valor(IDS.inputUbicacion),
    contenedor: valor(IDS.inputContenedor),
  };
}

/**
 * Selecciona programáticamente un espacio recién creado (lo llama la página
 * después de un alta in-place de Ubicación o Contenedor).
 */
export function seleccionarEspacioMinimapa(
  tipo: 'ubicacion' | 'contenedor',
  id: string,
): boolean {
  if (tipo === 'ubicacion') {
    // «En Tránsito» se selecciona desde su tarjeta externa, no desde el plano.
    if (estado.limbo && String(estado.limbo.id) === String(id)) {
      return seleccionarTransito(escribirSeleccion, render);
    }
    // Fila real de la planta a la que pertenece el espacio creado.
    return seleccionarAmbiente(String(id), puente);
  }

  // CONTENEDOR a CUALQUIER profundidad: la cadena de ancestros reales fija el
  // nivel visible y la pieza queda en naranja entre sus hermanos. Ya NO existe
  // el techo «mueble → caja» del recorrido viejo: un estante dentro de un
  // espacio dentro de un ropero se restaura igual que una caja raíz.
  return seleccionarContenedor(String(id), false, puente);
}

// =============================================================================
// SELECCIÓN INICIAL DESDE EL BACKEND (formulario de EDICIÓN de objeto)
// =============================================================================

/** Escribe un valor crudo en un input oculto del selector (red de seguridad). */
function escribirInput(id: string, valor: string): void {
  const input = el(id) as HTMLInputElement | null;
  if (input) input.value = valor;
}

/**
 * Fija el estado inicial activo del mapa con la ubicación YA persistida del
 * objeto (`ubicacion` + `contenedor`, cuyo `parent_contenedor` reconstruye la
 * cadena habitación → mueble → caja y deja el sector en NARANJA #f97316).
 *
 * La usa el formulario de edición: los datos del objeto llegan por fetch (no se
 * conocen en el render del servidor), así que la selección se aplica después de
 * cargar los espacios reales del Estok.
 */
export async function fijarSeleccionMinimapa(
  ubicacionId?: string | null,
  contenedorId?: string | null,
): Promise<void> {
  await cargarDatos();

  const ubicacionOk = ubicacionId
    ? seleccionarEspacioMinimapa('ubicacion', String(ubicacionId))
    : false;
  const contenedorOk = contenedorId
    ? seleccionarEspacioMinimapa('contenedor', String(contenedorId))
    : false;

  // Red de seguridad: si el espacio persistido ya no es navegable en el mapa,
  // los IDs que devolvió el backend igual viajan en el payload del formulario.
  if (ubicacionId && !ubicacionOk) escribirInput(IDS.inputUbicacion, String(ubicacionId));
  if (contenedorId && !contenedorOk) escribirInput(IDS.inputContenedor, String(contenedorId));

  render();
}

