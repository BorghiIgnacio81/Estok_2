// =============================================================================
// GEOMETRÍA GUARDADA EN SILENCIO (cachés en memoria, CERO re-render)
// -----------------------------------------------------------------------------
// El autoguardado del lienzo (drag / resize / perímetro) viaja en segundo plano
// y su respuesta NO puede re-renderizar el canvas ni reemplazar su nodo DOM.
// Por eso ya no emite `estok:espacios-cambiados` (ese latido repinta paneles por
// `innerHTML`). En su lugar despacha `estok:geometria-guardada`: un evento
// liviano que sólo actualiza las cachés/estado en memoria de otros módulos para
// que, al navegar y volver, las formas y dimensiones guardadas se conserven.
//
// Módulo puro: no toca el DOM, no hace fetch ni conoce el estado del lienzo.
// =============================================================================

export type RecursoGeometria = 'ubicaciones' | 'contenedores';

/** Par id + campos de geometría que viajaron al backend. */
export interface ItemGeometriaGuardada {
  id: string;
  valores: Record<string, unknown>;
}

export interface DetalleGeometriaGuardada {
  recurso: RecursoGeometria;
  items: ItemGeometriaGuardada[];
}

/** Normaliza el recurso REST del adaptador ('/ubicaciones' → 'ubicaciones'). */
export function recursoGeometria(recurso: string): RecursoGeometria {
  return recurso.includes('contenedor') ? 'contenedores' : 'ubicaciones';
}

/** Notifica (sin DOM) que una geometría quedó persistida en el backend. */
export function notificarGeometriaGuardada(
  recurso: string,
  items: ItemGeometriaGuardada[],
): void {
  if (typeof window === 'undefined' || !items.length) return;
  const detalle: DetalleGeometriaGuardada = { recurso: recursoGeometria(recurso), items };
  window.dispatchEvent(new CustomEvent<DetalleGeometriaGuardada>('estok:geometria-guardada', { detail: detalle }));
}

/** Campos de geometría/identidad que las cachés pueden conservar en memoria. */
const CAMPOS_GEOMETRIA = [
  'nombre',
  'ui_left',
  'ui_top',
  'ui_width',
  'ui_height',
  'fusion_grupo',
  'espacio_unico',
  'declarado_movible',
] as const;

/** Aplica los campos persistidos sobre un objeto en memoria (nunca sobre el DOM). */
export function aplicarGeometriaEnObjeto(
  obj: Record<string, unknown> | null | undefined,
  valores: Record<string, unknown>,
): void {
  if (!obj) return;
  for (const campo of CAMPOS_GEOMETRIA) {
    if (valores[campo] !== undefined) obj[campo] = valores[campo];
  }
}
