// =============================================================================
// TEXTOS CANÓNICOS DEL MOTOR DE PORTALES
// -----------------------------------------------------------------------------
// Cadenas de interfaz compartidas por más de un módulo de Almacenamiento. Viven
// acá (sin imports) para que los módulos PUROS de decisión —panelesPortales.ts—
// y los módulos de render —contenidoInternoNodo.ts— usen EXACTAMENTE el mismo
// texto sin acoplarse entre sí ni duplicar la cadena.
// =============================================================================

/**
 * TÍTULO EXACTO DE LAS CAJAS DE UN NIVEL:
 * «📦 Cajas y piezas de este nivel · tocá una para ver su contenido y soltarle
 * objetos».
 *
 *   · Título por defecto del selector de piezas del explorador modelable.
 *
 * NOTA (Lote 33): en el MODO INVENTARIO el encabezado del nivel terminal ya no
 * usa esta cadena —la cabecera izquierda lleva el nombre del compartimento
 * (📦 Interior de «Estante 1») y el Panel de Contenido no repite rótulo
 * interno—; se conserva como título por defecto del selector.
 */
export const TITULO_CAJAS_NIVEL =
  '📦 Cajas y piezas de este nivel · tocá una para ver su contenido y soltarle objetos';
