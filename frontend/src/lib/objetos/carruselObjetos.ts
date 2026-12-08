// =============================================================================
// VISTA CARRUSEL XL · COMPORTAMIENTO
// -----------------------------------------------------------------------------
// Estado + DOM del slider horizontal de la pantalla de objetos (el CUARTO modo
// del selector de vista). El HTML lo compone la capa pura
// lib/objetos/carruselObjetosRender.ts y los estilos viven en
// styles/carrusel-objetos.css.
//
// QUÉ RESUELVE ESTE MÓDULO
//   · SWIPE TÁCTIL: la pista usa `overflow-x-auto` + `scroll-snap-type: x
//     mandatory` (CSS); acá sólo se ESCUCHA el desplazamiento para mantener el
//     contador sincronizado con el objeto que quedó a la vista.
//   · FLECHAS LATERALES «‹ / ›»: navegación objeto por objeto. La delegación es
//     GLOBAL sobre `[data-carrusel-anterior]` / `[data-carrusel-siguiente]`, así
//     sobrevive a cada re-render del slider (los nodos se reemplazan por
//     innerHTML en cada carga/filtro).
//   · INDICADOR «3 de 15»: se reescribe en `[data-carrusel-contador]`.
//   · TECLADO: ← y → mueven un objeto, salvo que el foco esté en un control de
//     texto (buscador, comboboxes) donde las flechas tienen otro significado.
//
// Idempotente: `initCarruselObjetos()` se puede llamar varias veces.
// =============================================================================

/** Alojamiento del slider en /objetos.astro (contiene la pista y las flechas). */
const ID_ALOJAMIENTO = 'carruselObjetos';

/** Clase en <body> mientras la vista Carrusel XL está activa. */
export const CLASE_CUERPO_CARRUSEL = 'modo-carrusel-objetos';

const SEL_PISTA = '[data-carrusel-pista]';
const SEL_SLIDE = '[data-carrusel-slide]';
const SEL_CONTADOR = '[data-carrusel-contador]';
const SEL_ANTERIOR = '[data-carrusel-anterior]';
const SEL_SIGUIENTE = '[data-carrusel-siguiente]';

/** Índice (0-based) del objeto actualmente a la vista. */
let indiceActual = 0;

/** ¿Ya se instalaron las delegaciones globales? (guarda anti-duplicado). */
let inicializado = false;

/** Pistas que ya tienen su escucha de desplazamiento (el nodo se reemplaza). */
const pistasObservadas = new WeakSet<HTMLElement>();

// ---------------------------------------------------------------------------
// Acceso al DOM
// ---------------------------------------------------------------------------

/** Contenedor del slider (null mientras la vista carrusel no está montada). */
function alojamiento(): HTMLElement | null {
  return document.getElementById(ID_ALOJAMIENTO);
}

/** Pista horizontal con las tarjetas XL. */
function pista(): HTMLElement | null {
  const contenedor = alojamiento();
  return contenedor ? contenedor.querySelector<HTMLElement>(SEL_PISTA) : null;
}

/** Tarjetas de la pista, en orden. */
function slides(pistaActual: HTMLElement): HTMLElement[] {
  return Array.from(pistaActual.querySelectorAll<HTMLElement>(SEL_SLIDE));
}

/**
 * Posición real de una tarjeta respecto del inicio de la pista.
 *
 * Se calcula con rectángulos en vez de `offsetLeft` para no depender de cuál
 * sea el `offsetParent` de cada nodo.
 */
function desplazamiento(pistaActual: HTMLElement, slide: HTMLElement): number {
  const cajaPista = pistaActual.getBoundingClientRect();
  const cajaSlide = slide.getBoundingClientRect();
  return cajaSlide.left - cajaPista.left + pistaActual.scrollLeft;
}

/** Índice de la tarjeta cuyo centro está más cerca del centro de la pista. */
function indiceMasCercano(pistaActual: HTMLElement): number {
  const lista = slides(pistaActual);
  if (lista.length === 0) return 0;
  const cajaPista = pistaActual.getBoundingClientRect();
  const centroPista = cajaPista.left + pistaActual.clientWidth / 2;
  let cercano = 0;
  let menor = Number.POSITIVE_INFINITY;
  lista.forEach((slide, indice) => {
    const caja = slide.getBoundingClientRect();
    const distancia = Math.abs(caja.left + caja.width / 2 - centroPista);
    if (distancia < menor) {
      menor = distancia;
      cercano = indice;
    }
  });
  return cercano;
}

// ---------------------------------------------------------------------------
// Estado visible (contador + flechas)
// ---------------------------------------------------------------------------

/** Reescribe el indicador «N de M» y el estado habilitado de las flechas. */
function sincronizar(): void {
  const contenedor = alojamiento();
  const pistaActual = pista();
  if (!contenedor || !pistaActual) return;
  const lista = slides(pistaActual);
  const total = lista.length;
  const contador = contenedor.querySelector<HTMLElement>(SEL_CONTADOR);
  if (contador) {
    contador.textContent = total === 0
      ? '0 de 0'
      : (Math.min(indiceActual, total - 1) + 1) + ' de ' + total;
  }
  const anterior = contenedor.querySelector<HTMLButtonElement>(SEL_ANTERIOR);
  const siguiente = contenedor.querySelector<HTMLButtonElement>(SEL_SIGUIENTE);
  if (anterior) anterior.disabled = indiceActual <= 0;
  if (siguiente) siguiente.disabled = total === 0 || indiceActual >= total - 1;
}

// ---------------------------------------------------------------------------
// Navegación
// ---------------------------------------------------------------------------

/**
 * Lleva la pista al objeto `indice` (clampeado al rango real) y sincroniza el
 * contador. El desplazamiento es suave y deja la tarjeta centrada cuando la
 * pista es más ancha que la tarjeta (escritorio); en móvil la tarjeta ocupa
 * todo el ancho y el centrado es 0, así que el snap coincide exacto.
 */
function irA(indice: number): void {
  const pistaActual = pista();
  if (!pistaActual) return;
  const lista = slides(pistaActual);
  if (lista.length === 0) return;
  const destino = Math.min(Math.max(indice, 0), lista.length - 1);
  const slide = lista[destino];
  const centrado = Math.max(0, (pistaActual.clientWidth - slide.clientWidth) / 2);
  const objetivo = Math.max(0, desplazamiento(pistaActual, slide) - centrado);
  indiceActual = destino;
  pistaActual.scrollTo({ left: objetivo, behavior: 'smooth' });
  sincronizar();
}

/**
 * Escucha el desplazamiento (swipe táctil, rueda horizontal o arrastre de la
 * barra) y recalcula qué objeto quedó a la vista. Cada render reemplaza la
 * pista por un nodo nuevo, así que la escucha se instala por nodo (las viejas
 * desaparecen con su nodo) y se documenta en un WeakSet para no duplicarla.
 */
function observarDesplazamiento(pistaActual: HTMLElement): void {
  if (pistasObservadas.has(pistaActual)) return;
  pistasObservadas.add(pistaActual);
  let pendiente = 0;
  pistaActual.addEventListener('scroll', () => {
    if (pendiente) return;
    pendiente = window.requestAnimationFrame(() => {
      pendiente = 0;
      indiceActual = indiceMasCercano(pistaActual);
      sincronizar();
    });
  }, { passive: true });
}

/** ¿El foco está en un control donde ← → tienen otro significado? */
function flechasReservadas(evento: KeyboardEvent): boolean {
  const objetivo = evento.target as HTMLElement | null;
  if (!objetivo || !objetivo.closest) return false;
  return Boolean(objetivo.closest(
    'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="combobox"], [role="listbox"]',
  ));
}

/** Navegación por teclado: ← objeto anterior · → objeto siguiente. */
function alPulsarTecla(evento: KeyboardEvent): void {
  if (evento.key !== 'ArrowLeft' && evento.key !== 'ArrowRight') return;
  if (evento.altKey || evento.ctrlKey || evento.metaKey) return;
  // Sólo con la vista carrusel montada y visible (display:none ⇒ offsetParent null).
  const contenedor = alojamiento();
  if (!contenedor || contenedor.offsetParent === null) return;
  if (flechasReservadas(evento)) return;
  evento.preventDefault();
  irA(indiceActual + (evento.key === 'ArrowRight' ? 1 : -1));
}

/** Clic en las flechas laterales (delegación: sobrevive a los re-render). */
function alHacerClic(evento: MouseEvent): void {
  const objetivo = evento.target as HTMLElement | null;
  if (!objetivo || !objetivo.closest) return;
  const anterior = objetivo.closest(SEL_ANTERIOR);
  const siguiente = objetivo.closest(SEL_SIGUIENTE);
  if (!anterior && !siguiente) return;
  evento.preventDefault();
  irA(indiceActual + (siguiente ? 1 : -1));
}

// ---------------------------------------------------------------------------
// API pública
// ---------------------------------------------------------------------------

/**
 * Muestra u oculta el alojamiento del slider y la clase de cuerpo que oculta la
 * lista compacta de la vista móvil (sus filtros en cascada siguen visibles).
 */
export function activarVistaCarruselObjetos(activo: boolean): void {
  document.body.classList.toggle(CLASE_CUERPO_CARRUSEL, activo);
}

/**
 * Deja el slider en el primer objeto tras cada re-render del inventario:
 * el HTML se reconstruye desde el payload y el scroll vuelve a cero.
 */
export function reiniciarCarruselObjetos(): void {
  indiceActual = 0;
  const pistaActual = pista();
  if (pistaActual) {
    pistaActual.scrollLeft = 0;
    observarDesplazamiento(pistaActual);
  }
  sincronizar();
}

/**
 * Instala las delegaciones globales del slider (clic en flechas + teclado) y la
 * escucha de la pista ya montada. Idempotente: la llaman el controlador del
 * listado una sola vez por carga de página.
 */
export function initCarruselObjetos(): void {
  if (inicializado) return;
  inicializado = true;
  document.addEventListener('click', alHacerClic);
  document.addEventListener('keydown', alPulsarTecla);
  // Al cambiar el tamaño de la ventana el centrado de las tarjetas cambia:
  // se recalcula el índice a la vista sin mover el scroll.
  window.addEventListener('resize', () => {
    const pistaActual = pista();
    if (!pistaActual) return;
    indiceActual = indiceMasCercano(pistaActual);
    sincronizar();
  });
  const pistaActual = pista();
  if (pistaActual) observarDesplazamiento(pistaActual);
  sincronizar();
}
