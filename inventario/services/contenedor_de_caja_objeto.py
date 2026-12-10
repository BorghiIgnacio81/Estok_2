"""
MATERIALIZACIÓN FÍSICA DE UN OBJETO-CAJA: su registro en `Contenedor` (tipo CAJA).

PROBLEMA QUE RESUELVE
    Un Objeto declarado caja (`es_contenedor=True`, CAJA LLENA / lote en foto,
    categoría «Cajas y Contenedores» o rótulo «Caja …») se guardaba SÓLO como
    Objeto: la marca alcanzaba para clasificarlo en la columna «📦 Cajas y
    Muebles» de la canasta, pero NO existía el espacio físico que aloja cosas.
    Consecuencia real (alta por foto/IA, «Caja Ropa y lanas»): la caja aparecía
    como un objeto más del inventario y era IMPOSIBLE guardar elementos dentro
    de ella por Drag & Drop, porque todo destino de suelta del motor espacial
    resuelve la FK `Contenedor` (`Objeto.contenedor` / `parent_contenedor`), no
    la de un Objeto.

REGLA ÚNICA (idempotente y no destructiva)
    Todo Objeto que declare ser caja recibe UN registro `Contenedor` espejo con
    la taxonomía física correcta (`tipo='CAJA'`, móvil, monolítico):

      · `ubicacion`          → la del objeto; si el objeto cuelga de un mueble,
                               la del mueble; si no tiene ninguna, el limbo
                               «En Tránsito» del Estok (misma regla que el alta
                               de cajas: nunca se inventa una habitación).
      · `parent_contenedor`  → el mueble/estante que ya alojaba al objeto (así
                               la caja sigue viviendo donde estaba). NUNCA una
                               CAJA ni un OBJETO padre: `Contenedor.save()`
                               promueve ese padre a MUEBLE_MOVIL y degradaría
                               una caja real.
      · `declarado_movible`  → True (bulto de inventario declarado).
      · `espacio_unico`      → True (bloque monolítico: recibe objetos de forma
                               DIRECTA, sin caer en «En Tránsito Interno»).
      · `esta_llena` / `cantidad_objetos_lote` → espejo de la declaración del
                               lote en foto (badge «Caja llena» / «Lote foto»).

    El Objeto queda como el ESPEJO de dualidad de ese Contenedor (misma regla
    que `_crear_registro_espejo_mudable` para muebles):
      · `especificaciones.es_espejo_contenedor = True` (marca de dualidad),
      · `especificaciones.caja_contenedor = '<uuid del Contenedor>'`,
      · `contenedor = <ese Contenedor>` (FK real, sin casillero: no duplica
        presencia en los visores espaciales),
      · `es_contenedor = True` (la marca explícita del operador se conserva).

    De este modo la caja se lista UNA sola vez —como `Contenedor` tipo CAJA, en
    la columna «📦 Cajas y Muebles»— y su ficha/panel siguen mostrando los datos
    del Objeto (fotos, categoría, valor) por la regla de dualidad ya existente
    (`services/objeto_espacio.obtener_objeto_espejo`).

SE INVOCA DESDE
    · `services.clasificacion_contenedor_objeto.asegurar_clasificacion_contenedor`
      (que corre en el POST/PUT de `/objetos/` y en la señal post_save de
      `Objeto`, es decir TODO camino de escritura: alta manual, foto/IA,
      mudanza, arrastre, comandos de datos).
    · `services.ai_vision_creacion` (flujo de foto/IA) para reportar el id.
    · `manage.py convertir_cajas_a_contenedor` (conversión de cajas existentes).

Idempotente: si el Objeto ya es el espejo de un Contenedor, no hace nada. Los
espejos de muebles creados por `crear_objeto_espejo` también quedan excluidos
por la misma marca, así que nunca se duplica el bulto.
"""

import logging

from ..models import Contenedor
from .objeto_espacio import MARCA_ESPEJO
from .taxonomia_contenedor import TIPO_CAJA, TIPO_OBJETO

logger = logging.getLogger(__name__)

# Clave (dentro de `Objeto.especificaciones`) con el UUID del Contenedor que
# materializa la caja. Es la contracara consultable de la FK `contenedor`.
CLAVE_CONTENEDOR_CAJA = 'caja_contenedor'

# Tipos de Contenedor que NUNCA pueden ser padre de una caja materializada:
# `Contenedor.save()` promueve un padre CAJA/OBJETO a MUEBLE_MOVIL al recibir
# una sub-división, y eso degradaría una caja real en mueble.
TIPOS_PADRE_PROHIBIDOS = (TIPO_CAJA, TIPO_OBJETO)


def _especificaciones(objeto):
    """Copia del JSON de especificaciones (nunca el dict compartido del modelo)."""
    return dict(objeto.especificaciones or {})


def tiene_contenedor_de_caja(objeto, especificaciones=None):
    """
    True si el Objeto YA está materializado como caja física.

    Sólo mira memoria (la marca de dualidad + la FK `contenedor`): es el corte
    barato que usan la señal y los comandos para no repetir el trabajo ni
    consultar la base en cada guardado.
    """
    datos = _especificaciones(objeto) if especificaciones is None else especificaciones
    return bool(datos.get(MARCA_ESPEJO)) and objeto.contenedor_id is not None


def contenedor_de_caja(objeto):
    """Contenedor (tipo CAJA) que materializa al Objeto, o None si no lo tiene."""
    if not tiene_contenedor_de_caja(objeto):
        return None
    return Contenedor.objects.filter(pk=objeto.contenedor_id).first()


def _estok_del_objeto(objeto):
    """Estok (tenant) real del Objeto: propio, de su habitación o de su padre."""
    if objeto.estok_id:
        return objeto.estok
    if objeto.ubicacion_id and objeto.ubicacion is not None:
        return objeto.ubicacion.estok
    if objeto.contenedor_id and objeto.contenedor is not None:
        return objeto.contenedor.ubicacion.estok
    return None


def _ubicacion_de_la_caja(objeto, estok):
    """
    Habitación donde nace el Contenedor: la del objeto, la de su contenedor
    padre o —sin ninguna referencia física— el limbo «En Tránsito» del Estok.
    """
    if objeto.ubicacion_id and objeto.ubicacion is not None:
        return objeto.ubicacion
    if objeto.contenedor_id and objeto.contenedor is not None:
        return objeto.contenedor.ubicacion
    from .mudanza_service import asegurar_ubicacion_limbo

    return asegurar_ubicacion_limbo(estok)


def _padre_de_la_caja(objeto):
    """
    Mueble/estante que ya alojaba al objeto (nunca una CAJA ni un OBJETO).

    Preserva la topología real: la caja materializada queda DENTRO del mismo
    mueble donde el operador había guardado el bulto. Con un padre CAJA/OBJETO
    se deja la caja en la raíz de la misma habitación para no disparar la
    promoción automática del padre a MUEBLE_MOVIL (`Contenedor.save()`).
    """
    padre = objeto.contenedor if objeto.contenedor_id else None
    if padre is None:
        return None
    if str(getattr(padre, 'tipo', '') or '').upper() in TIPOS_PADRE_PROHIBIDOS:
        return None
    return padre


def asegurar_contenedor_de_caja(objeto):
    """
    Garantiza el Contenedor (tipo CAJA) del Objeto-caja. Devuelve el Contenedor
    creado, o None si no hacía falta / no se pudo materializar.

    No propaga excepciones hacia el llamador: la materialización es una mejora
    de coherencia, nunca debe tumbar el guardado del inventario.
    """
    # Import diferido: `clasificacion_contenedor_objeto` importa este módulo.
    from .clasificacion_contenedor_objeto import es_objeto_caja

    if objeto is None or objeto.pk is None:
        return None
    if not es_objeto_caja(objeto):
        return None
    especificaciones = _especificaciones(objeto)
    if tiene_contenedor_de_caja(objeto, especificaciones):
        return None
    if especificaciones.get(MARCA_ESPEJO) and objeto.contenedor_id is None:
        # La caja física fue ELIMINADA (la FK quedó en NULL y el Objeto
        # conserva la marca de dualidad): el registro quedó liberado y no debe
        # resucitar un Contenedor nuevo en cada guardado. Para volver a tener
        # caja, el operador la crea de nuevo.
        return None

    estok = _estok_del_objeto(objeto)
    if estok is None:
        logger.info(
            "Caja «%s» (%s) sin Estok resoluble: no se materializa el Contenedor.",
            getattr(objeto, 'nombre', ''), objeto.pk,
        )
        return None

    try:
        contenedor = Contenedor(
            nombre=str(objeto.nombre or 'Caja')[:200],
            descripcion=objeto.descripcion or '',
            ubicacion=_ubicacion_de_la_caja(objeto, estok),
            parent_contenedor=_padre_de_la_caja(objeto),
            # Bulto de inventario declarado + bloque monolítico (recibe objetos
            # de forma directa, sin caer en «En Tránsito Interno»).
            es_inmueble=False,
            declarado_movible=True,
            espacio_unico=True,
            # CAJA LLENA / LOTE EN FOTO: alimenta el badge de estado.
            esta_llena=bool(getattr(objeto, 'esta_llena', False)),
            cantidad_objetos_lote=getattr(objeto, 'cantidad_objetos_lote', None),
        )
        # TAXONOMÍA FORZADA: el tipo NO se infiere del nombre ni del parentesco
        # (un objeto-caja guardado dentro de otro sería CONJUNTO). La declaración
        # del operador manda: es una CAJA.
        contenedor.tipo = TIPO_CAJA
        contenedor._tipo_explicito = True
        contenedor.save()
    except Exception as exc:  # pragma: no cover - defensivo
        logger.warning(
            "No se pudo materializar el Contenedor de la caja «%s» (%s): %s",
            getattr(objeto, 'nombre', ''), objeto.pk, exc,
        )
        return None

    # DUALIDAD Contenedor ⇄ Objeto (misma marca que los espejos de muebles).
    especificaciones[CLAVE_CONTENEDOR_CAJA] = str(contenedor.pk)
    especificaciones[MARCA_ESPEJO] = True
    objeto.especificaciones = especificaciones
    objeto.es_contenedor = True
    objeto.contenedor = contenedor
    # Un espejo NUNCA ocupa un casillero fino: duplicaría su presencia en los
    # visores espaciales (el espacio físico ahora es el Contenedor).
    objeto.parent_grid_row = None
    objeto.parent_grid_col = None
    objeto.save(update_fields=[
        'especificaciones', 'es_contenedor', 'contenedor',
        'parent_grid_row', 'parent_grid_col',
    ])

    logger.info(
        "Caja materializada: Objeto «%s» (%s) → Contenedor CAJA %s en «%s».",
        objeto.nombre, objeto.pk, contenedor.pk,
        getattr(contenedor.ubicacion, 'nombre', '') or 'sin ubicación',
    )
    return contenedor
