// =============================================================================
// PRESERVACIÓN DE SCROLL EN EL RE-RENDERIZADO DE LOS LIENZOS
// -----------------------------------------------------------------------------
// Los refrescos asíncronos de los planos (arrastrar, redimensionar o editar una
// habitación/mueble → PUT al backend → re-lectura → innerHTML nuevo) pueden
// reposicionar el scroll del navegador y producir un salto visual brusco de
// arriba a abajo. Este helper captura la posición vigente de `window.scrollY` y
// la REAFIRMA tras la mutación del DOM (sincrónicamente y en los frames
// siguientes), de modo que el usuario nunca pierda su ubicación mientras modela.
//
// Regla de diseño: NO reemplaza a un `scrollIntoView`/foco DESEADO (navegación
// explícita). Solo neutraliza los saltos NO pedidos, por eso su uso es seguro en
// cualquier refresco de lienzo disparado por un gesto de edición.
// =============================================================================

/** Punto de scroll interno de un contenedor del plano. */
export interface PuntoScrollContenedor {
  el: HTMLElement;
  top: number;
  left: number;
}

/** Foto del viewport: ventana + scroll interno de los contenedores del plano. */
export interface VistaScroll {
  x: number;
  y: number;
  contenedores: PuntoScrollContenedor[];
}

/**
 * Contenedores cuyo scroll interno NUNCA debe moverse durante un guardado:
 * cada lienzo elástico (`[data-lienzo-pu]`) y su cadena de ancestros (paneles
 * con `overflow: auto/scroll`). No se toca `transform`/zoom/pan: el ciclo de
 * guardado jamás escribe estilos de zoom ni de paneo.
 */
function contenedoresDelPlano(): HTMLElement[] {
  if (typeof document === 'undefined') return [];
  const vistos = new Set<HTMLElement>();
  document.querySelectorAll<HTMLElement>('[data-lienzo-pu]').forEach((lienzo) => {
    vistos.add(lienzo);
    let padre = lienzo.parentElement;
    while (padre && padre !== document.body && padre !== document.documentElement) {
      vistos.add(padre);
      padre = padre.parentElement;
    }
  });
  return Array.from(vistos);
}

/** Captura la ventana + el scroll interno de los contenedores del plano. */
export function capturarVistaScroll(): VistaScroll {
  return {
    x: window.scrollX,
    y: window.scrollY,
    contenedores: contenedoresDelPlano().map((el) => ({
      el,
      top: el.scrollTop,
      left: el.scrollLeft,
    })),
  };
}

/** Reafirma la ventana en `(x, y)` ahora y en los frames siguientes del re-flow. */
function reafirmarVentana(x: number, y: number): void {
  if (window.scrollX === x && window.scrollY === y) return;
  // `instant` ANULA el `scroll-behavior: smooth` global (styles/global.css):
  // sin animación el re-render no produce la "vibración" que en iOS Safari
  // se percibía al encadenar varios gestos de edición.
  try {
    window.scrollTo({ left: x, top: y, behavior: 'instant' });
  } catch {
    // Navegadores viejos sin `behavior: instant`: se anula el smooth inline.
    const raiz = document.documentElement;
    const previo = raiz.style.scrollBehavior;
    raiz.style.scrollBehavior = 'auto';
    window.scrollTo(x, y);
    raiz.style.scrollBehavior = previo;
  }
}

/** Restaura la ventana y el scroll interno de cada contenedor del plano. */
function reafirmarContenedores(contenedores: PuntoScrollContenedor[]): void {
  for (const punto of contenedores) {
    const el = punto.el;
    if (!el.isConnected) continue;
    if (el.scrollTop !== punto.top) el.scrollTop = punto.top;
    if (el.scrollLeft !== punto.left) el.scrollLeft = punto.left;
  }
}

/** Reafirma una vista capturada ahora y en los frames siguientes del re-flow. */
export function reafirmarVistaScroll(vista: VistaScroll): void {
  const aplicar = (): void => {
    reafirmarVentana(vista.x, vista.y);
    reafirmarContenedores(vista.contenedores);
  };
  aplicar();
  requestAnimationFrame(aplicar);
  window.setTimeout(aplicar, 60);
  window.setTimeout(aplicar, 200);
}

/** Reafirma el scroll de la ventana en `(x, y)` (API histórica). */
export function reafirmarScroll(x: number, y: number): void {
  reafirmarVistaScroll({ x, y, contenedores: [] });
}

/**
 * Ejecuta `mutacion` conservando la posición de scroll actual de la ventana y
 * de los contenedores del plano. Pensado para un re-render SÍNCRONO.
 */
export function preservarScroll(mutacion: () => void): void {
  const vista = capturarVistaScroll();
  mutacion();
  reafirmarVistaScroll(vista);
}

/**
 * Envuelve una tarea de guardado/refresco ASÍNCRONA: captura la vista antes de
 * correrla y la reafirma al terminar (la respuesta vive después del `await`).
 */
export async function preservarScrollAsync(tarea: () => Promise<void>): Promise<void> {
  const vista = capturarVistaScroll();
  await tarea();
  reafirmarVistaScroll(vista);
}
