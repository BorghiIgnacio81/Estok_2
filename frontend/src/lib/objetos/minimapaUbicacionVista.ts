// =============================================================================
// VISTA DEL MINIMAPA 2D DE UBICACIÓN (ModalMinimapaUbicacion) · capa 100% PURA
// -----------------------------------------------------------------------------
// Construye el contenido del modal que se abre al tocar la UBICACIÓN de una fila
// del modo «📄 Tabla / Compacta» de /objetos:
//
//   1. BREADCRUMB completo con flechas (Planta Alta ➔ Habitación Atrás ➔
//      Armario Espejo ➔ Estante 2).
//   2. CADENA DE MINIMAPAS 2D de la ruta (casita de la planta + plano
//      proporcional de habitaciones + muebles/estantes reales) con el nodo
//      EXACTO resaltado en NARANJA (#f97316) y los de procedencia atenuados.
//   3. CASILLERO EXACTO (F·C) dentro de la grilla interna del contenedor, si el
//      objeto tiene coordenadas persistidas y el contenedor declara su grilla.
//   4. Acceso rápido «Ir al lienzo de almacenamiento» (enlace profundo real).
//
// CERO lógica de dibujo propia: el trazo lo emiten los motores canónicos
//   · lib/rutaCajaMinimapas.ts      → resolverRutaGeografica (cadena + texto)
//   · lib/minimapa.ts               → minimapaRectangularSvg (grilla F·C)
//   · lib/mapa/rutaMapaAlmacenamiento.ts → urlMapaContenedor (enlace profundo)
// Sin fetch y sin DOM: la capa de pantalla vive en minimapaUbicacionModal.ts.
// =============================================================================

import { escapeHtml as esc } from '../escapeHtml';
import { grillaDeContenedor, resolverRutaGeografica } from '../rutaCajaMinimapas';
import { minimapaRectangularSvg } from '../minimapa';
import { urlMapaContenedor } from '../mapa/rutaMapaAlmacenamiento';

/** Datos que viajan en los `data-*` de la celda «Ubicación» de la tabla. */
export interface DatosMinimapaUbicacion {
  /** ID del Objeto (sólo para el título/accesibilidad: no se inventa una ruta). */
  objetoId?: string | null;
  /** Nombre del Objeto mostrado en el encabezado del modal. */
  objetoNombre?: string | null;
  /** ID de la Ubicación (habitación/ambiente) donde reside. */
  ubicacionId?: string | null;
  /** ID del contenedor MÁS PROFUNDO que lo aloja (caja/estante/mueble). */
  contenedorId?: string | null;
  /** Casillero (1-based) del objeto dentro de la grilla de su contenedor. */
  gridFila?: number | null;
  /** Columna (1-based) del objeto dentro de la grilla de su contenedor. */
  gridColumna?: number | null;
  /** Texto de respaldo cuando el contexto geográfico no resuelve la ruta. */
  ubicacionTexto?: string | null;
}

/** Vista ya resuelta del modal (la consume la capa de DOM). */
export interface VistaMinimapaUbicacion {
  /** Nombre del objeto (encabezado). */
  titulo: string;
  /** Niveles legibles de la ruta, en orden descendente. */
  migas: string[];
  /** Cadena de minimapas analíticos ('' si no hay geometría real). */
  cadenaHtml: string;
  /** Plano de la grilla interna con el casillero exacto ('' si no aplica). */
  casilleroHtml: string;
  /** Micro-texto del casillero («F2·C3 dentro de «Armario Espejo»»). */
  casilleroDetalle: string;
  /** Enlace profundo al lienzo de /almacenamiento. */
  mapaUrl: string;
  /** Aviso honesto cuando no hay plano que dibujar ('' si hay mapa). */
  aviso: string;
}

/** Separadores aceptados en los textos de ruta del backend/frontend. */
const SEPARADORES_RUTA = /\s*(?:>|·|➔|→)\s*/;

/**
 * Niveles legibles de la ruta. Prefiere el texto del motor geográfico (misma
 * fuente que las tarjetas) y cae al `ubicacion_display` de la API cuando el
 * contexto todavía no resolvió la cadena. Nunca inventa niveles.
 */
function migasDeRuta(textoMotor: string, respaldo: string): string[] {
  const fuente = String(textoMotor || '').trim() || String(respaldo || '').trim();
  if (!fuente) return [];
  return fuente
    .split(SEPARADORES_RUTA)
    .map((nivel) => nivel.trim())
    .filter((nivel) => nivel !== '');
}

/** Casillero (1-based) válido o null (nunca un 0/NaN silencioso). */
function casillero(valor: number | null | undefined): number | null {
  const numero = Math.floor(Number(valor));
  return Number.isFinite(numero) && numero > 0 ? numero : null;
}

/**
 * BLOQUE DEL CASILLERO EXACTO: grilla interna REAL del contenedor con la celda
 * del objeto en naranja. Requiere las tres piezas (fila, columna y grilla
 * declarada); si falta alguna devuelve vacío en vez de un plano de relleno.
 */
function casilleroDeObjeto(datos: DatosMinimapaUbicacion): { html: string; detalle: string } {
  const fila = casillero(datos.gridFila);
  const columna = casillero(datos.gridColumna);
  if (!fila || !columna) return { html: '', detalle: '' };
  const grilla = grillaDeContenedor(datos.contenedorId);
  if (!grilla) return { html: '', detalle: '' };
  const svg = minimapaRectangularSvg({
    filas: grilla.filas,
    columnasPorFila: grilla.columnasPorFila,
    filaActiva: fila,
    columnaActiva: columna,
  });
  if (!svg) return { html: '', detalle: '' };
  return {
    html: '<div class="modal-minimapa-ubicacion__casillero-lienzo">' + svg + '</div>',
    detalle: 'Casillero F' + fila + '·C' + columna + ' dentro de «' + grilla.nombre + '»',
  };
}

/**
 * Resuelve la vista completa del modal. `resolverRutaGeografica` debe llamarse
 * con el contexto geográfico YA cargado (cargarContextoRutaCaja): la capa de
 * pantalla lo espera antes de pedir esta vista.
 */
export function construirVistaMinimapaUbicacion(
  datos: DatosMinimapaUbicacion,
): VistaMinimapaUbicacion {
  const ubicacionId = String(datos.ubicacionId || '').trim() || null;
  const contenedorId = String(datos.contenedorId || '').trim() || null;
  const ruta = resolverRutaGeografica(
    { ubicacion: ubicacionId, contenedor: contenedorId },
    // El modal destaca SOLO la ubicación exacta (los padres quedan atenuados).
    { todosActivos: false },
  );
  const slot = casilleroDeObjeto(datos);
  const migas = migasDeRuta(ruta.texto, String(datos.ubicacionTexto || ''));
  const hayPlano = Boolean(ruta.minimapas) || Boolean(slot.html);

  return {
    titulo: String(datos.objetoNombre || '').trim() || 'Objeto sin nombre',
    migas,
    cadenaHtml: ruta.minimapas,
    casilleroHtml: slot.html,
    casilleroDetalle: slot.detalle,
    mapaUrl: urlMapaContenedor(contenedorId),
    aviso: hayPlano
      ? ''
      : 'Este elemento todavía no tiene una ubicación física dibujable en el plano. '
        + 'Asignale un ambiente, mueble o caja para verlo acá.',
  };
}

/** Breadcrumb completo con flechas ➔ (el último nivel es la ubicación actual). */
function migasMinimapaHtml(migas: string[]): string {
  if (!migas.length) return '';
  const niveles = migas.map((nivel, indice) => {
    const actual = indice === migas.length - 1;
    const pieza = '<li class="modal-minimapa-ubicacion__miga'
      + (actual ? ' modal-minimapa-ubicacion__miga--actual' : '') + '"'
      + (actual ? ' aria-current="location"' : '')
      + ' title="' + esc(nivel) + '">' + esc(nivel) + '</li>';
    if (indice === 0) return pieza;
    return '<li class="modal-minimapa-ubicacion__miga-flecha" aria-hidden="true">➔</li>' + pieza;
  });
  return '<nav class="modal-minimapa-ubicacion__migas" aria-label="Ruta completa de la ubicación">'
    + '<ol class="modal-minimapa-ubicacion__lista-migas">' + niveles.join('') + '</ol>'
    + '</nav>';
}

/**
 * HTML COMPLETO del cuerpo + pie del modal (el overlay lo monta la capa de DOM).
 * Cada bloque sólo se emite si tiene contenido real: nunca cajones vacíos.
 */
export function panelMinimapaUbicacionHtml(vista: VistaMinimapaUbicacion): string {
  const migas = migasMinimapaHtml(vista.migas);
  const cadena = vista.cadenaHtml
    ? '<div class="modal-minimapa-ubicacion__cadena">' + vista.cadenaHtml + '</div>'
    : '';
  const casillero = vista.casilleroHtml
    ? '<section class="modal-minimapa-ubicacion__bloque modal-minimapa-ubicacion__bloque--casillero">'
      + '<h3 class="modal-minimapa-ubicacion__subtitulo">🎯 Casillero exacto</h3>'
      + vista.casilleroHtml
      + '<p class="modal-minimapa-ubicacion__detalle">' + esc(vista.casilleroDetalle) + '</p>'
      + '</section>'
    : '';
  const aviso = vista.aviso
    ? '<p class="modal-minimapa-ubicacion__aviso">📍 ' + esc(vista.aviso) + '</p>'
    : '';
  return '<div class="modal-minimapa-ubicacion__panel" role="document">'
    + '<header class="modal-minimapa-ubicacion__cabecera">'
    + '<div class="modal-minimapa-ubicacion__titulos">'
    + '<p class="modal-minimapa-ubicacion__eyebrow">🗺️ Minimapa de ubicación</p>'
    + '<h2 class="modal-minimapa-ubicacion__titulo" id="modalMinimapaUbicacionTitulo">'
    + esc(vista.titulo) + '</h2>'
    + '</div>'
    + '<button type="button" class="modal-minimapa-ubicacion__cerrar" data-mm-cerrar'
    + ' aria-label="Cerrar el minimapa de ubicación">✕</button>'
    + '</header>'
    + '<div class="modal-minimapa-ubicacion__cuerpo" data-mm-cuerpo>'
    + migas + cadena + casillero + aviso
    + '</div>'
    + '<footer class="modal-minimapa-ubicacion__pie">'
    + '<button type="button" class="modal-minimapa-ubicacion__btn-secundario" data-mm-cerrar>'
    + 'Cerrar</button>'
    + '<a class="modal-minimapa-ubicacion__btn-mapa" href="' + esc(vista.mapaUrl) + '">'
    + '<span aria-hidden="true">🗺️</span><span>Ir al lienzo de almacenamiento</span></a>'
    + '</footer>'
    + '</div>';
}
