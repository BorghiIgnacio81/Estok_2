"""
SECCIÓN «📦 Objetos en Contenedor» del listado de Objetos (`/objetos`).

PROBLEMA QUE RESUELVE
    Los objetos guardados DENTRO de una caja, de un mueble o de un espacio
    lógico sólo aparecían como viñetas plegadas dentro de la tarjeta de su
    contenedor. Al quitar los filtros —o al filtrar por categoría
    («Coleccionables», «Artesanías»)— el ítem quedaba oculto y el inventario
    parecía incompleto.

QUÉ DEVUELVE
    Una LISTA PLANA (sin jerarquía) de los objetos que viven dentro de algún
    contenedor, para que el cliente pinte una tarjeta por ítem con la insignia
    de su ubicación («📦 En Caja 02»). Cada ítem conserva el payload completo de
    `ObjetoListSerializer` y agrega:

      · `tipo='objeto'`        → mismo contrato que las viñetas del árbol.
      · `contenedor_tipo`      → 'caja' | 'mueble' | 'espacio'.
      · `contenedor_etiqueta`  → nombre legible del contenedor que lo aloja.

    NUNCA duplica: las tarjetas de contenedor siguen mostrando su contenido
    plegado, «Objetos Sueltos o sin Caja» sólo lista los ítems sin hogar y los
    propios contenedores (Objetos declarados caja) se listan como TARJETA de la
    SECCIÓN 1, no como ítem contenido.

RESOLUCIÓN DEL CONTENEDOR «VISIBLE» (búsqueda / filtros)
    Un objeto puede colgar DIRECTAMENTE de una sub-división interna que el
    listado no estructura (estante, cajonera, conjunto). Antes, esos ítems se
    descartaban de la lista plana y sólo se veían como viñeta plegada dentro de
    la tarjeta del Mueble Mayor: al buscar «HP» la pantalla mostraba únicamente
    «Armario Espejo (2)» en lugar de las dos tarjetas individuales. Ahora se
    sube por la cadena de ancestros (`padres_por_id`) hasta el PRIMER contenedor
    LISTADO (caja o mueble) y la insignia muestra ESE nombre, así la coincidencia
    se lista individualmente con su ubicación real («🗄 En Armario Espejo»).

OPTIMIZACIÓN
    Se resuelve en memoria sobre el listado YA serializado y los mapas de
    contenedores del Estok: cero consultas N+1.
"""

from .arbol_inventario_datos import clave_orden_natural

# Etiquetas de la insignia por naturaleza física del contenedor.
ETIQUETA_TIPO_CONTENEDOR = {
    'caja': '📦 En',
    'mueble': '🗄 En',
    'espacio': '🧩 En',
}


def etiqueta_contenedor(tipo, nombre) -> str:
    """Insignia legible de la tarjeta: «📦 En Caja 02»."""
    prefijo = ETIQUETA_TIPO_CONTENEDOR.get(tipo, '📦 En')
    limpio = str(nombre or '').strip()
    return f'{prefijo} {limpio}' if limpio else ''


def contenedor_visible(
    clave,
    *,
    cajas_por_id,
    contenedores_por_id,
    padres_por_id=None,
):
    """
    Contenedor LISTADO (caja o mueble) que aloja a un objeto, subiendo por la
    cadena de ancestros.

    Un ítem puede colgar DIRECTAMENTE de una sub-división interna que el listado
    no estructura (estante/cajonera/conjunto): en ese caso el contenedor «real»
    del objeto no está en ninguno de los dos mapas. Se sube por `padres_por_id`
    (el mapa liviano id → parent_contenedor_id del Estok) hasta el PRIMER
    ancestro que sí se lista, que es el que dibuja la tarjeta del Mueble Mayor.

    Devuelve `(tipo, contenedor)` con `tipo` ∈ {'caja', 'mueble'}, o `None` si
    ningún ancestro pertenece a un contenedor listado (registro fantasma).
    """
    visitados = set()
    cursor = str(clave) if clave else None
    while cursor and cursor not in visitados:
        visitados.add(cursor)
        if cursor in cajas_por_id:
            return 'caja', cajas_por_id[cursor]
        if cursor in contenedores_por_id:
            return 'mueble', contenedores_por_id[cursor]
        if not padres_por_id:
            return None
        padre = padres_por_id.get(cursor)
        cursor = str(padre) if padre is not None else None
    return None


def objetos_en_contenedor(
    objetos_serializados,
    *,
    cajas_por_id,
    contenedores_por_id,
    ids_objeto_contenedor,
    es_espejo=None,
    padres_por_id=None,
):
    """
    Lista plana de Objetos que viven DENTRO de un contenedor del Estok.

    `ids_objeto_contenedor` son los Objetos declarados caja/contenedor: se
    excluyen porque se listan como TARJETA de la SECCIÓN 1. `es_espejo` es el
    predicado de dualidad Contenedor ⇄ Objeto (registro espejo del propio
    espacio), que nunca debe aparecer como ítem contenido.

    `padres_por_id` es el mapa id → parent_contenedor_id del Estok: permite
    resolver el contenedor LISTADO de un objeto que cuelga de una sub-división
    interna (ver `contenedor_visible`), en vez de descartarlo.
    """
    declarados = {str(ident) for ident in (ids_objeto_contenedor or ())}
    items = []

    for od in objetos_serializados or []:
        if str(od.get('id')) in declarados:
            continue

        contenedor_id = od.get('contenedor')
        if contenedor_id:
            resuelto = contenedor_visible(
                contenedor_id,
                cajas_por_id=cajas_por_id,
                contenedores_por_id=contenedores_por_id,
                padres_por_id=padres_por_id,
            )
            if resuelto is None:
                # Contenedor fantasma (borrado/migrado): el objeto se recupera
                # en «Objetos Sueltos o sin Caja», nunca acá.
                continue
            tipo, contenedor = resuelto
            if es_espejo is not None and es_espejo(od, contenedor):
                continue
            nombre = str(getattr(contenedor, 'nombre', '') or '')
            items.append({
                **od,
                'tipo': 'objeto',
                'contenedor_tipo': tipo,
                'contenedor_etiqueta': nombre,
            })
            continue

        # Sin contenedor físico: sólo entra si cuelga de un Objeto contenedor
        # («espacio» lógico declarado por el operador).
        padre = od.get('objeto_padre')
        if padre and str(padre) in declarados:
            items.append({
                **od,
                'tipo': 'objeto',
                'contenedor_tipo': 'espacio',
                'contenedor_etiqueta': str(od.get('objeto_padre_nombre') or ''),
            })

    items.sort(
        key=lambda o: (
            clave_orden_natural(o.get('contenedor_etiqueta') or ''),
            clave_orden_natural(o.get('nombre') or ''),
        ),
    )
    return items
