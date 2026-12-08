// =============================================================================
// MODO DE VISTA DE /objetos · Tabla / Normal / Tarjetas Grandes / Carrusel XL
// -----------------------------------------------------------------------------
// Estado ÚNICO del selector segmentado de 4 posiciones que vive justo debajo de
// la barra de filtros de la pantalla de objetos:
//   · 'tabla'    → 📄 Tabla / Compacta: filas de detalle con minifoto y
//                  encabezados ordenables (lib/objetos/tablaObjetosRender.ts).
//   · 'normal'   → 🎴 Normal: tarjetas medianas de siempre (modo por defecto).
//   · 'grande'   → 🖼️ Tarjetas Grandes: galería visual con tarjetas amplias y la
//                  fotografía como protagonista (styles/vista-objetos-modos.css).
//   · 'carrusel' → 🎠 Carrusel XL: slider horizontal de exhibición, un objeto por
//                  vista, con flechas, contador «3 de 15» y swipe táctil
//                  (lib/objetos/carruselObjetosRender.ts + carruselObjetos.ts).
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


/** Modo de arranque cuando no hay preferencia guardada. */
const MODO_POR_DEFECTO: ModoVistaObjetos = 'normal';

/** Caché en memoria: evita leer localStorage en cada render. */
let modoActual: ModoVistaObjetos | null = null;

/** ¿El valor es un modo válido del selector? (guarda contra datos corruptos). */
export function esModoVistaObjetos(valor: unknown): valor is ModoVistaObjetos {
  return typeof valor === 'string' && (MODOS_VISTA_OBJETOS as string[]).includes(valor);
}

/**
 * Modo vigente: primero la caché, después localStorage y, si no hay nada
 * guardado (o el almacenamiento está bloqueado), el modo por defecto.
 */
export function leerModoVistaObjetos(): ModoVistaObjetos {
  if (modoActual) return modoActual;
  try {
    const guardado = localStorage.getItem(CLAVE_PREF_VISTA_OBJETOS);
    modoActual = esModoVistaObjetos(guardado) ? guardado : MODO_POR_DEFECTO;
  } catch {
    // Modo privado estricto o almacenamiento bloqueado: la UI sigue funcionando.
    modoActual = MODO_POR_DEFECTO;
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
  const botones = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-modo-vista]'),
  );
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
 * Aplica al contenedor raíz de las secciones la clase del modo activo
 * (`vista-objetos--tabla` | `--normal` | `--grande` | `--carrusel`). El CSS de
 * styles/vista-objetos-modos.css usa esa clase para agrandar las tarjetas o
 * ensanchar la grilla en la galería visual.
 */
export function aplicarClaseModoVista(
  raiz: HTMLElement | null,
  modo: ModoVistaObjetos,
): void {
  if (!raiz) return;
  for (const candidato of MODOS_VISTA_OBJETOS) {
    raiz.classList.toggle('vista-objetos--' + candidato, candidato === modo);
  }
}
