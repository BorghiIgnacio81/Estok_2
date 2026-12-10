// =============================================================================
// MODO DE VISTA DE /objetos · Tabla / Normal / Tarjetas Grandes / Slide Show
// -----------------------------------------------------------------------------
// Estado ÚNICO del selector segmentado de 4 posiciones que vive justo debajo de
// la barra de filtros de la pantalla de objetos:
//   · 'tabla'    → 📄 Tabla / Compacta: filas de detalle con minifoto y
//                  encabezados ordenables (lib/objetos/tablaObjetosRender.ts).
//   · 'normal'   → 🎴 Normal: tarjetas medianas de siempre (modo por defecto en
//                  escritorio).
//   · 'grande'   → 🖼️ Tarjetas Grandes: galería visual con tarjetas amplias y la
//                  fotografía como protagonista (styles/vista-objetos-modos.css).
//   · 'carrusel' → 🎬 Slide Show: slider horizontal de exhibición, un objeto por
//                  vista, con flechas, contador «3 de 15» y swipe táctil
//                  (lib/objetos/carruselObjetosRender.ts + carruselObjetos.ts).
//                  Es el modo por defecto en PANTALLAS CHICAS: la tarjeta de
//                  exhibición aprovecha mejor el alto del teléfono.
//
// La preferencia se guarda en localStorage (`pref_vista_objetos`) para que el
// operador conserve su modo al navegar y volver a la pantalla. El módulo avisa
// a la capa de render con un callback: NO conoce el payload del inventario ni
// pinta tarjetas (eso vive en listadoJerarquicoVista.ts).
// =============================================================================

/** Modos soportados por el selector de vista. */
export type ModoVistaObjetos = 'tabla' | 'normal' | 'grande' | 'carrusel';

/** Clave de localStorage con la preferencia del operador. */
export const CLAVE_PREF_VISTA_OBJETOS = 'pref_vista_objetos';

/** Todos los modos, en el orden del selector (izquierda → derecha). */
export const MODOS_VISTA_OBJETOS: ModoVistaObjetos[] = ['tabla', 'normal', 'grande', 'carrusel'];


/**
 * Corte de «pantalla chica» en píxeles. Es el MISMO umbral que usa el CSS del
 * selector (`@media (max-width: 767px)` en styles/selector-modo-vista.css), así
 * el modo por defecto y las opciones visibles nunca se contradicen.
 */
const ANCHO_PANTALLA_CHICA_PX = 767;

/** Modo de arranque en escritorio cuando no hay preferencia guardada. */
const MODO_POR_DEFECTO_ESCRITORIO: ModoVistaObjetos = 'normal';

/** Modo de arranque en móvil: la tarjeta de exhibición ocupa toda la pantalla. */
const MODO_POR_DEFECTO_MOVIL: ModoVistaObjetos = 'carrusel';

/**
 * ¿La ventana actual es una pantalla chica (teléfono)?
 *
 * Se consulta `matchMedia` y no `window.innerWidth` para respetar el mismo
 * criterio que el CSS; si la API no existe (SSR, navegador viejo) se asume
 * escritorio, que es el comportamiento histórico.
 */
function esPantallaChica(): boolean {
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(max-width: ' + ANCHO_PANTALLA_CHICA_PX + 'px)').matches;
  } catch {
    return false;
  }
}

/**
 * Modo de arranque cuando el operador NO tiene preferencia guardada:
 * «Slide Show» en pantallas chicas y «Normal» en escritorio.
 */
function modoPorDefecto(): ModoVistaObjetos {
  return esPantallaChica() ? MODO_POR_DEFECTO_MOVIL : MODO_POR_DEFECTO_ESCRITORIO;
}

/** Caché en memoria: evita leer localStorage en cada render. */
let modoActual: ModoVistaObjetos | null = null;

/** ¿El valor es un modo válido del selector? (guarda contra datos corruptos). */
export function esModoVistaObjetos(valor: unknown): valor is ModoVistaObjetos {
  return typeof valor === 'string' && (MODOS_VISTA_OBJETOS as string[]).includes(valor);
}

/**
 * Modo vigente: primero la caché, después localStorage y, si no hay nada
 * guardado (o el almacenamiento está bloqueado), el modo por defecto
 * —«Slide Show» en pantallas chicas, «Normal» en escritorio—.
 */
export function leerModoVistaObjetos(): ModoVistaObjetos {
  if (modoActual) return modoActual;
  try {
    const guardado = localStorage.getItem(CLAVE_PREF_VISTA_OBJETOS);
    modoActual = esModoVistaObjetos(guardado) ? guardado : modoPorDefecto();
  } catch {
    // Modo privado estricto o almacenamiento bloqueado: la UI sigue funcionando.
    modoActual = modoPorDefecto();
  }
  return modoActual;
}

/** Persiste el modo elegido y actualiza la caché en memoria. */
export function guardarModoVistaObjetos(modo: ModoVistaObjetos): void {
  modoActual = modo;
  try {
    localStorage.setItem(CLAVE_PREF_VISTA_OBJETOS, modo);
  } catch {
    // Sin localStorage se pierde la memoria entre sesiones, no la funcionalidad.
  }
}

/**
 * Marca visualmente el botón activo: `aria-pressed` para lectores de pantalla y
 * la clase `is-activo` que define el estilo del segmento elegido.
 */
function marcarBotonActivo(botones: HTMLButtonElement[], modo: ModoVistaObjetos): void {
  for (const boton of botones) {
    const activo = boton.dataset.modoVista === modo;
    boton.classList.toggle('is-activo', activo);
    boton.setAttribute('aria-pressed', activo ? 'true' : 'false');
  }
}

/** Botones del selector montados en la pantalla (vacío si la vista no lo monta). */
function botonesSelector(): HTMLButtonElement[] {
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-modo-vista]'),
  );
}

/**
 * RE-AFIRMA el estado visual del selector con el modo vigente.
 *
 * Es la pieza que DESACOPLA la vista del buscador: la invocan el arranque
 * (`initSelectorModoVistaObjetos`) y CADA volcado del inventario (vía
 * `aplicarClaseModoVista`). Así una búsqueda de texto —que sólo recorta el
 * payload— nunca deja la botonera sin su segmento `is-activo` / `aria-pressed`.
 * Idempotente y no-op en las pantallas que no montan el selector.
 */
export function sincronizarBotoneraModoVista(modo: ModoVistaObjetos): void {
  marcarBotonActivo(botonesSelector(), modo);
}

/**
 * Conecta el selector segmentado de la página y devuelve el modo vigente.
 *
 * `alCambiar` se ejecuta SÓLO cuando el operador elige otra posición (la
 * sincronización inicial del botón activo no dispara re-render). Es idempotente
 * respecto de la posición activa: volver a tocar el modo ya elegido no hace nada.
 */
export function initSelectorModoVistaObjetos(
  alCambiar: (modo: ModoVistaObjetos) => void,
): ModoVistaObjetos {
  const botones = botonesSelector();
  const modo = leerModoVistaObjetos();
  marcarBotonActivo(botones, modo);

  for (const boton of botones) {
    boton.addEventListener('click', () => {
      const elegido = boton.dataset.modoVista;
      if (!esModoVistaObjetos(elegido)) return;
      if (elegido === leerModoVistaObjetos()) return;
      guardarModoVistaObjetos(elegido);
      marcarBotonActivo(botones, elegido);
      alCambiar(elegido);
    });
  }

  return modo;
}

/**
 * Aplica el MODO DE VISTA ACTIVO a la pantalla completa, en una sola puerta:
 *
 *   1. LIENZO · clase del modo en el contenedor raíz de las secciones
 *      (`vista-objetos--tabla` | `--normal` | `--grande` | `--carrusel`). El CSS
 *      de styles/vista-objetos-modos.css la usa para agrandar las tarjetas o
 *      ensanchar la grilla de la galería visual.
 *   2. BOTONERA · re-afirma el segmento `is-activo` / `aria-pressed` del
 *      selector. La vista elegida NO depende del término del buscador
 *      (`searchQuery`): escribir en el input sólo recorta el payload, y este
 *      re-afirmado garantiza que el estilo activo y la disposición del listado
 *      sobrevivan intactos a cada re-render de la búsqueda.
 */
export function aplicarClaseModoVista(
  raiz: HTMLElement | null,
  modo: ModoVistaObjetos,
): void {
  if (raiz) {
    for (const candidato of MODOS_VISTA_OBJETOS) {
      raiz.classList.toggle('vista-objetos--' + candidato, candidato === modo);
    }
  }
  sincronizarBotoneraModoVista(modo);
}
