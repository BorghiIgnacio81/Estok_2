// =============================================================================
// REGLA ESTRICTA ANTI-DUPLICACIÓN DE MAPAS 2D (Almacenamiento)
// -----------------------------------------------------------------------------
// El operador NUNCA puede ver el MISMO plano 2D dibujado en dos cuadrantes a la
// vez. Cuando la columna secundaria iba a pintar el mapa que ya ocupa el
// cuadrante activo, la pantalla quedaba con dos copias del mismo lienzo (sólo
// cambiaban los botones de cada copia) y no se distinguía el CONTEXTO superior
// del nivel que se está modelando.
//
// Tres capas de defensa, en este orden:
//   1. DECISIÓN (pura): `esMapaDelActivo()` / `puedeDibujarSecundario()` —
//      `panelesPortales.anclaDe()` la consulta por identidad de nodo
//      (mapa_id === mapa_activo_id) y monta el panel de contenido en su lugar.
//   2. CONTROL FINAL (DOM): `eliminarMapasDuplicados()` compara los lienzos
//      REALMENTE pintados (`data-lienzo-pu[data-mapa-id]`) de las dos columnas
//      después de cada render y retira los de la secundaria que repitan id.
//   3. FALLBACK DE CONTENIDO: `panelSecundarioHtml()` devuelve el listado de
//      OBJETOS y CAJAS del espacio; si todavía no hay nada, devuelve '' y la
//      columna queda limpia y despejada (nunca con un plano repetido).
//
// Módulo de render PURO + helpers de DOM acotados: no hace fetch ni persiste.
// =============================================================================

import { escapeHtml } from '../../mapaJerarquico';
import { espacioIdActivo } from './estadoPortales';
import type { NodoPortal } from './estadoPortales';
import type { InteriorNodo } from './datosNodosPortales';
// Listado reutilizado del panel del nivel: tarjetas de cajas/sub-espacios y la
// tabla de objetos con su columna «División». Cero markup duplicado.
import {
  contenidoInternoHtml,
  initContenidoInterno,
  selectorPiezasHtml,
} from './contenidoInternoNodo';

/** Atributo que declara QUÉ nodo dibuja un lienzo 2D (fuente del control). */
export const MAPA_ID_ATTR = 'data-mapa-id';

/**
 * Atributo que declara que el host de un visor está oficiando de CUADRANTE
 * SECUNDARIO (ancla del nivel superior). Lo escribe `pintarAncla` en el nivel
 * vigente y lo leen los visores históricos para no pintar jamás el mapa del nodo
 * ACTIVO, incluso antes de que la física de paneles reubique el host.
 */
export const ROL_ANCLA_ATTR = 'data-rol-ancla';

/**
 * ¿Este host está en ROL DE ANCLA (contexto superior)? Se resuelve por el
 * atributo declarado por la cascada y, como refuerzo, por su posición real en la
 * columna izquierda (la física mueve el mismo host entre columnas).
 */
export function enRolAncla(host: HTMLElement | null): boolean {
  if (!host) return false;
  return host.getAttribute(ROL_ANCLA_ATTR) === '1' || Boolean(host.closest('#contenidoPanelIzquierdo'));
}

/** Id normalizado ('' → null) para comparar siempre por UUID real. */
function idDe(valor: string | null | undefined): string | null {
  const limpio = String(valor ?? '').trim();
  return limpio ? limpio : null;
}

/**
 * ¿Este id es el MAPA DEL CUADRANTE ACTIVO? (tope de la pila de portales).
 * Comparación estricta por UUID: nunca por nombre, posición ni «primer espacio».
 */
export function esMapaDelActivo(id: string | null | undefined): boolean {
  const candidato = idDe(id);
  const activo = idDe(espacioIdActivo());
  return Boolean(candidato && activo && candidato === activo);
}

/**
 * ¿Se puede dibujar el mapa `id` en la columna SECUNDARIA (izquierda)?
 * Falso cuando no hay plano de nivel superior (`null`) o cuando ese plano es el
 * mismo del cuadrante activo.
 */
export function puedeDibujarSecundario(id: string | null | undefined): boolean {
  const candidato = idDe(id);
  if (!candidato) return false;
  return !esMapaDelActivo(candidato);
}

/**
 * ¿El lienzo está REALMENTE visible? (no dentro de un host con `hidden`).
 * Evita falsos positivos con hosts de niveles anteriores que quedaron ocultos en
 * la columna izquierda: el control sólo compara planos que el operador ve.
 */
function lienzoVisible(lienzo: HTMLElement): boolean {
  return lienzo.offsetParent !== null;
}

/**
 * Firma de CONTENIDO de un lienzo: ids de las tarjetas (divisiones/muebles) que
 * dibuja, ordenados. Dos lienzos con la misma firma SON el mismo mapa aunque se
 * hayan renderizado con ids distintos (ese era el espejo que el operador veía).
 */
function firmaLienzo(lienzo: HTMLElement): string {
  return [...lienzo.querySelectorAll<HTMLElement>('[data-inplace-card][data-id]')]
    .map((carta) => carta.dataset.id ?? '')
    .filter(Boolean)
    .sort()
    .join('|');
}

/** Lienzos 2D VISIBLES de un cuadrante, con su id declarado y su firma. */
function lienzosDe(scope: ParentNode | null): { id: string | null; firma: string }[] {
  if (!scope) return [];
  return [...scope.querySelectorAll<HTMLElement>(`[data-lienzo-pu][${MAPA_ID_ATTR}]`)]
    .filter((lienzo) => lienzoVisible(lienzo))
    .map((lienzo) => ({ id: idDe(lienzo.dataset.mapaId), firma: firmaLienzo(lienzo) }));
}

/**
 * CONTROL FINAL DE NO REPETICIÓN (post-render).
 *
 * Compara los lienzos 2D del cuadrante ACTIVO contra los del SECUNDARIO y RETIRA
 * del secundario todo bloque de lienzo (`[data-lienzo-elastico]`, o sea el plano
 * con su cabecera de botones) que sea EL MISMO MAPA:
 *   · por identidad de nodo  → `mapa_id === mapa_activo_id`, o
 *   · por contenido          → dibuja exactamente las mismas tarjetas.
 * Devuelve las marcas retiradas para que el llamador monte el listado de objetos
 * y cajas en su lugar.
 *
 * Es idempotente y barato (una consulta al DOM por render) y cubre CUALQUIER
 * camino de render, incluso los asíncronos de los visores históricos.
 */
export function eliminarMapasDuplicados(
  secundario: HTMLElement | null,
  activo: HTMLElement | null,
): string[] {
  const lienzosActivos = lienzosDe(activo);
  if (!lienzosActivos.length) return [];
  const idsActivos = new Set(lienzosActivos.map((l) => l.id).filter((id): id is string => !!id));
  // Firma de contenido: SIEMPRE no vacía (un lienzo sin tarjetas no firma nada,
  // así dos planos vacíos no se consideran «el mismo mapa»).
  const firmasActivas = new Set(lienzosActivos.map((l) => l.firma).filter((firma) => firma.length > 0));
  if (!idsActivos.size && !firmasActivas.size) return [];
  const retirados = new Set<string>();
  const bloques = new Set<HTMLElement>();
  secundario?.querySelectorAll<HTMLElement>(`[data-lienzo-pu][${MAPA_ID_ATTR}]`).forEach((lienzo) => {
    if (!lienzoVisible(lienzo)) return;
    const id = idDe(lienzo.dataset.mapaId);
    const firma = firmaLienzo(lienzo);
    const mismoId = Boolean(id && idsActivos.has(id));
    const mismoContenido = Boolean(firma && firmasActivas.has(firma));
    if (!mismoId && !mismoContenido) return;
    retirados.add(id ?? 'mismo-contenido');
    // Se retira el LIENZO COMPLETO (marco + cabecera de creación/fusión) y no
    // sólo la cuadrícula: el cuadrante secundario no debe quedar con los botones
    // de un plano que ya no dibuja.
    bloques.add(lienzo.closest<HTMLElement>('[data-lienzo-elastico]') ?? lienzo);
  });
  bloques.forEach((bloque) => bloque.remove());
  return [...retirados];
}

/**
 * FALLBACK DE CONTENIDO de la columna secundaria.
 *
 * Devuelve el listado de OBJETOS y CAJAS del espacio (tarjetas de cajas /
 * sub-espacios + tabla de objetos guardados con su división). Si el espacio
 * todavía no tiene nada, devuelve `''`: la columna queda limpia y despejada en
 * lugar de repetir el plano 2D.
 */
export function panelSecundarioHtml(nodo: NodoPortal, interior: InteriorNodo | null): string {
  if (!nodo) return '';
  const piezas = interior?.piezas ?? [];
  const objetos = interior?.objetos ?? [];
  const profundos = interior?.objetosProfundos ?? [];
  const nombre = escapeHtml(nodo.nombre);
  // Tarjetas de cajas / sub-espacios (navegables por `data-portal-abrir`).
  const cajas = selectorPiezasHtml(piezas, { titulo: `📦 Cajas y piezas de «${nombre}»` });
  // Tabla de objetos guardados (directos + los que viven en divisiones internas).
  const hayObjetos = objetos.length > 0 || profundos.length > 0;
  const objetosHtml = hayObjetos ? contenidoInternoHtml(nodo, objetos, profundos) : '';
  if (!cajas && !objetosHtml) return '';
  return `<div class="ancla-listado" data-ancla-listado data-ancla-nodo="${escapeHtml(nodo.id)}">
    <p class="ancla-listado-tit">📦 Objetos y cajas de «${nombre}»</p>
    <p class="ancla-listado-sub">El plano 2D de este espacio ocupa la columna central: acá ves su contenido, sin repetir el mapa.</p>
    ${cajas}
    ${objetosHtml}
  </div>`;
}

/**
 * Pinta el panel secundario en su host exclusivo. Devuelve `true` cuando hay
 * contenido; con `false` el llamador deja la columna limpia (host oculto).
 */
export function pintarPanelSecundario(
  host: HTMLElement | null,
  nodo: NodoPortal,
  interior: InteriorNodo | null,
): boolean {
  if (!host) return false;
  const html = panelSecundarioHtml(nodo, interior);
  host.innerHTML = html;
  if (!html) return false;
  // Chips de filtro por división de la tabla de objetos (idempotente por render).
  initContenidoInterno(host);
  return true;
}
