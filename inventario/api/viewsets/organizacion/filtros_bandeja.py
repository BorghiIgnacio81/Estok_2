"""
Filtro ORM de la canasta «🧺 ELEMENTOS POR UBICAR» (`?bandeja=true`).

Fuente ÚNICA de la regla con la que `ContenedorViewSet` entrega las CAJAS de la
canasta. Se movió acá desde `contenedores.py` (Lote 28) para sostener el límite
de 400 líneas por archivo y para que la regla y su documentación tengan un único
dueño.

REGLA VIGENTE (PostgreSQL = autoridad; el cliente la re-verifica con
`esBultoMovibleDeBandeja` y reparte los bultos entre las TRES pestañas):

    1. WHITELIST FÍSICA → caja móvil (`tipo='CAJA'`, `es_inmueble=False`).
       Muebles, estanterías (`CONJUNTO`), muebles fijos y cualquier
       `es_inmueble=True` quedan fuera: NUNCA son bultos de la canasta.

    2. SIN CONTENEDOR PADRE → `parent_contenedor IS NULL`.
       Es la condición PRIMARIA de «Cajas Sueltas»: la pieza no está metida
       dentro de otra caja ni de un mueble, así que es una caja RAÍZ lista para
       arrastrarse a una división, estante o casillero del lienzo. Una caja
       guardada dentro de un mueble ya está ubicada y no se lista.

    3. PURGA DE ARQUITECTURA FIJA → se descarta toda pieza con geometría propia
       de plano (`qe_geometria_de_plano`: `ui_left`/`ui_top` fuera del origen o
       altura modelada ≠ 'auto'), SALVO el rescate del limbo de mudanza. Las
       habitaciones «Espacio N» nacen como `tipo=CAJA` con `ui_*` de su cuarto,
       así que sin esta purga aparecerían como «cajas sueltas». Las cajas
       REALES dibujadas en el minimapa de un mueble tienen `parent_contenedor`
       y ya quedaron fuera por la regla 2, así que la purga no las alcanza.

SE RETIRARON LOS FILTROS SECUNDARIOS QUE OCULTABAN CAJAS VÁLIDAS
    La versión anterior exigía además que la pieza entrara por algún «canal de
    reconocimiento» (`declarado_movible=True`, `en_transito_interno=True`,
    rótulo que empieza por «Caja» o limbo de mudanza). Como el alta rápida
    «+ Nueva Caja / Contenedor» persiste `declarado_movible=False` y el operador
    puede rotular la caja con cualquier nombre («Herramientas», «Ferretería»…),
    cajas REALES con objetos adentro desaparecían de la canasta y no había forma
    de arrastrarlas. `parent_contenedor IS NULL` es la única condición que
    decide si la caja está suelta.

El reparto entre pestañas lo resuelve `bandejaPestanas.ts` (módulo puro) sobre
el payload ya normalizado, sin consultas extra.
"""

from ....services.mudanza_service import q_limbo_de_mudanza
from ....services.taxonomia_contenedor import (
    TIPO_CAJA,
    qe_geometria_de_plano,
)


def aplicar_filtro_bandeja(qs, estok_id):
    """
    Aplica la regla de la canasta «Elementos por ubicar» al queryset recibido.

    Devuelve TODAS las cajas móviles RAÍZ del Estok (sin contenedor padre),
    estén ubicadas en una habitación o en el limbo de mudanza.

    `estok_id` es el Estok activo (header `X-Estok-Id` o query param): acota el
    canal del limbo para que el limbo de OTRO inquilinato jamás se filtre en la
    canasta (aislamiento multi-tenant intacto).

    ORDEN DE LA REGLA
        1. Whitelist física (`tipo=CAJA`, `es_inmueble=False`): sólo cajas
           móviles; muebles y estructuras ancladas nunca entran.
        2. `parent_contenedor IS NULL`: la caja NO está metida dentro de otra
           caja ni de un mueble. Es la condición PRIMARIA de «Cajas Sueltas».
        3. Purga de arquitectura fija (`qe_geometria_de_plano`), con RESCATE del
           limbo de mudanza: una caja mudada puede conservar geometría residual
           de su Estok anterior y aun así debe poder verse y arrastrarse.
    """
    # 1 · whitelist física: sólo cajas móviles del inventario.
    qs = qs.filter(es_inmueble=False, tipo=TIPO_CAJA)
    # 2 · condición PRIMARIA: la caja es RAÍZ (no está dentro de nada).
    qs = qs.filter(parent_contenedor__isnull=True)
    # 3 · la arquitectura del plano (habitaciones «Espacio N», zonas modeladas)
    #     se descarta, salvo la caja rescatada del limbo de mudanza.
    return qs.exclude(~q_limbo_de_mudanza(estok_id) & qe_geometria_de_plano())
