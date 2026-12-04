// =============================================================================
// CONTRATO DEL BACKEND — DTO canónicos de Ubicación, Contenedor y Objeto
// -----------------------------------------------------------------------------
// Las respuestas de /api/ubicaciones/, /api/contenedores/ y /api/objetos/ se
// modelaban con MÁS DE 30 interfaces locales repartidas por lib/, cada una con
// su propio subconjunto de campos (y a veces con nombres distintos para el
// mismo dato). Eso hacía imposible saber cuál era el contrato real y permitía
// que un módulo "viera" campos que otro no (auditoría §3.2).
//
// Acá vive el núcleo COMPARTIDO de esos tres recursos: `id` + `nombre` son
// obligatorios (los devuelve siempre el backend) y el resto es opcional, porque
// cada endpoint serializa un subconjunto distinto.
//
// REGLA DE USO:
// - Un módulo que necesita TODO el contrato importa el DTO de acá.
// - Un módulo que sólo necesita una parte lo deriva con `Pick` /
//   `Required<Pick<...>>` en vez de redeclarar los campos (así el campo sigue
//   existiendo en un único lugar).
// - Los "view models" (ObjetoArbol, ObjetoDecision, ObjetoDnD, objetos de la
//   canasta, etc.) siguen siendo tipos de PRESENTACIÓN: no van acá.
// =============================================================================

/** Foto de un objeto tal como la devuelve el backend (contrato mínimo). */
export interface FotoDTO {
  id?: string;
  /** URL de la imagen (`/media/objetos/...`). */
  imagen?: string;
  descripcion?: string | null;
  es_principal?: boolean;
  fecha_subida?: string;
  orden?: number | null;
}

/**
 * Ubicación (planta, habitación, división del Mapa Estok o espacio virtual).
 * Geometría `ui_*` = posición persistida en % del lienzo del padre.
 */
export interface UbicacionDTO {
  id: string;
  nombre: string;
  piso?: string | null;
  tipo?: string | null;
  es_inmueble?: boolean;
  /** «Espacio Único»: bloque monolítico sin subdivisiones internas. */
  espacio_unico?: boolean;
  /** Espacios fusionados en «L»: mismo valor = mismo espacio físico. */
  fusion_grupo?: string | null;
  parent_ubicacion?: string | null;
  parent_ubicacion_id?: string | null;
  parent_ubicacion_nombre?: string | null;
  parent_grid_row?: number | null;
  parent_grid_col?: number | null;
  grid_filas?: number | null;
  grid_columnas?: number | null;
  grid_filas_config?: number[] | null;
  grid_colspan?: number | null;
  grid_rowspan?: number | null;
  /** Pared de la puerta arrastrable (TOP | BOTTOM | LEFT | RIGHT). */
  posicion_puerta?: string | null;
  largo?: string | number | null;
  ancho?: string | number | null;
  alto?: string | number | null;
  foto?: string | null;
  objetos_count?: number;
  contenedores_count?: number;
  sububicaciones_count?: number;
  /** Espacio VIRTUAL de sistema (limbo «En Tránsito» / «Zona de Mudanza»). */
  es_espacio_virtual?: boolean;
  ui_left?: string | null;
  ui_top?: string | null;
  ui_width?: string | null;
  ui_height?: string | null;
}

/**
 * Contenedor (mueble, caja, estante o arquitectura fija del espacio).
 * `declarado_movible` distingue el bulto mudable de la arquitectura del plano.
 */
export interface ContenedorDTO {
  id: string;
  nombre: string;
  descripcion?: string | null;
  tipo?: string | null;
  /**
   * Mueble FIJO adherido al inmueble (ropero/armario empotrado): el mapa lo
   * trata como MUEBLE ingresable aunque todavía no tenga divisiones creadas.
   */
  es_inmueble?: boolean;
  espacio_unico?: boolean;
  declarado_movible?: boolean | null;
  /** FK de la ubicación física que ocupa. */
  ubicacion?: string | null;
  ubicacion_id?: string | null;
  ubicacion_nombre?: string | null;
  procedencia_nombre?: string | null;
  parent_contenedor?: string | null;
  parent_grid_row?: number | null;
  parent_grid_col?: number | null;
  /**
   * Grilla interna del mueble (casilleros) que se dibuja al abrirlo. El backend
   * la serializa como entero, pero los módulos del mapa la normalizan a string
   * en algunos payloads: el contrato acepta ambos.
   */
  grid_filas?: number | string | null;
  grid_columnas?: number | string | null;
  grid_filas_config?: number[] | null;
  fusion_grupo?: string | null;
  largo?: string | number | null;
  ancho?: string | number | null;
  alto?: string | number | null;
  material?: string | null;
  tipo_madera?: string | null;
  objetos_count?: number;
  /** Sub-contenedores directos (estantes/cajas internas): habilita «entrar». */
  subcontenedores_count?: number;
  foto?: string | null;
  ui_left?: string | null;
  ui_top?: string | null;
  ui_width?: string | null;
  ui_height?: string | null;
}

/**
 * Objeto del inventario. Referencia a su espacio por FK (`ubicacion`,
 * `contenedor`) y trae los nombres resueltos para no tener que cruzar listados.
 */
export interface ObjetoDTO {
  id: string;
  nombre: string;
  descripcion?: string | null;
  tipo?: string | null;
  estok?: string | null;
  ubicacion?: string | null;
  ubicacion_id?: string | null;
  ubicacion_nombre?: string | null;
  /** Ruta jerárquica legible ya armada por el backend. */
  ubicacion_display?: string | null;
  contenedor?: string | null;
  contenedor_id?: string | null;
  contenedor_nombre?: string | null;
  contenedor_etiqueta?: string | null;
  objeto_padre?: string | null;
  es_contenedor?: boolean;
  categoria?: string | null;
  categoria_nombre?: string | null;
  categoria_slug?: string | null;
  foto?: string | null;
  foto_principal?: string | null;
  fotos?: FotoDTO[];
  estado_conservacion?: string | null;
  estado_carga?: string | null;
  color?: string | null;
  valor_estimado?: string | number | null;
  fecha_registro?: string | null;
  parent_grid_row?: number | null;
  parent_grid_col?: number | null;
  en_transito_interno?: boolean;
  deleted_at?: string | null;
}
