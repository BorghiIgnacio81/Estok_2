"""
COINCIDENCIA DE CONTENEDORES EN LA BÚSQUEDA DEL LISTADO DE OBJETOS (/objetos).

CONTEXTO (bug «busco 03 y no aparece mi Caja 03»):
`GET /api/contenedores/arbol/?search=<texto>` filtraba SOLO los Objetos por
`nombre`/`descripcion` (`arbol_inventario_datos.objetos_del_estok`). Los
Contenedores (cajas y muebles) nunca se evaluaban por sí mismos y la poda
posterior del servicio dejaba únicamente los contenedores con CONTENIDO
coincidente. Resultado real: una caja cuyo NOMBRE coincide («Caja 03»), cuyo
QR/etiqueta coincide o cuyo OBJETO ESPEJO coincide desaparecía del listado si
ninguno de sus objetos internos contenía el término.

REGLA ÚNICA (este módulo, sin duplicar la lógica en la vista ni en el cliente).
Un Contenedor COINCIDE POR SU PROPIA ETIQUETA cuando el término normalizado:

  1. está contenido en su `nombre`               («Caja 03» ⊃ «03»),
  2. está contenido en su `descripcion`,
  3. es un fragmento del CÓDIGO QR / ETIQUETA impresa, es decir del UUID que
     codifica la etiqueta (`QRService._build_contenedor_url` →
     `<SITE_URL>/api/objetos/?contenedor=<uuid>`). Se acepta tanto el prefijo
     del UUID copiado a mano como el UUID completo pegado dentro de la URL
     escaneada. Los términos demasiado cortos (< 4 caracteres) o que no son
     hexadecimales se descartan para no arrastrar medio inventario,
  4. o su OBJETO ESPEJO (registro dual Contenedor + Objeto, ver
     `espejo_contenedor.py`) coincide con el término. Ese espejo puede
     conservar el rótulo VIEJO del contenedor si el operador la renombró.

`ids_contenedor_por_espejo` es la ÚNICA consulta ORM del módulo (1 query por
búsqueda, cero N+1): los demás criterios se resuelven en memoria sobre los
contenedores que el árbol ya cargó con la taxonomía estricta.
"""

import re

from django.db.models import Q

from ..models import Objeto
from .espejo_contenedor import q_objeto_es_espejo

# Un fragmento de UUID copiado del QR sólo contiene hexadecimales y guiones.
_PATRON_CODIGO = re.compile(r'^[0-9a-f-]+$')

# Mínimo de caracteres hexadecimales para intentar la coincidencia por código.
# Con 4 el universo se reduce a 1/65.536 de los UUID posibles: nunca arrastra
# medio inventario como haría un «03» de dos dígitos.
LARGO_MINIMO_CODIGO = 4


def normalizar_termino_busqueda(search):
    """Término del buscador normalizado (string, sin espacios, minúsculas)."""
    return str(search or '').strip().lower()


def _texto_coincide(valor, termino):
    """¿El término está contenido en el texto? (case-insensitive)."""
    return bool(valor) and termino in str(valor).lower()


def es_fragmento_de_codigo(termino):
    """
    ¿El término parece un fragmento del UUID que codifica el QR/etiqueta?

    Descarta los términos con espacios, acentos o símbolos: un «caja 03» jamás
    debe intentar compararse contra un UUID.
    """
    return (
        bool(termino)
        and len(termino) >= LARGO_MINIMO_CODIGO
        and _PATRON_CODIGO.match(termino) is not None
    )


def coincide_con_codigo_qr(contenedor, termino):
    """
    ¿El término es (parte de) la ETIQUETA QR del contenedor?

    El QR impreso codifica la URL `.../api/objetos/?contenedor=<uuid>`, así que
    se aceptan las dos formas reales de uso:

      · el UUID completo o su prefijo, copiado a mano desde la etiqueta,
      · el UUID ya embebido en la URL completa que devuelve el escáner (ese
        texto NO es hexadecimal, por eso se evalúa antes del patrón).
    """
    codigo = str(contenedor.pk).lower()
    if codigo and codigo in termino:
        return True
    if not es_fragmento_de_codigo(termino):
        return False
    return codigo.startswith(termino)


def contenedor_coincide_por_etiqueta(contenedor, search):
    """
    ¿El CONTENEDOR coincide por sí mismo con el término buscado?

    Evalúa nombre, descripción y código QR/etiqueta. Es pura respecto del ORM:
    recibe un Contenedor ya cargado y no ejecuta consultas.
    """
    termino = normalizar_termino_busqueda(search)
    if not termino or contenedor is None:
        return False
    if _texto_coincide(getattr(contenedor, 'nombre', ''), termino):
        return True
    if _texto_coincide(getattr(contenedor, 'descripcion', ''), termino):
        return True
    return coincide_con_codigo_qr(contenedor, termino)


def ids_contenedor_por_espejo(estok_id, search):
    """
    Ids (str) de los contenedores cuyo OBJETO ESPEJO coincide con el término.

    1 sola consulta ORM: el espejo es el registro dual del Contenedor
    (`es_espejo_contenedor` / heurística estructural de `espejo_contenedor.py`)
    y puede conservar el rótulo VIEJO si el operador renombró el contenedor.
    """
    termino = normalizar_termino_busqueda(search)
    if not termino or estok_id is None:
        return set()
    filtro_texto = Q(nombre__icontains=termino) | Q(descripcion__icontains=termino)
    ids = (
        Objeto.objects.filter(
            deleted_at__isnull=True,
            contenedor__isnull=False,
            parent_grid_row__isnull=True,
            parent_grid_col__isnull=True,
            estok_id=estok_id,
        )
        .filter(q_objeto_es_espejo())
        .filter(filtro_texto)
        .values_list('contenedor_id', flat=True)
    )
    return {str(cid) for cid in ids}


def ids_coincidentes_por_etiqueta(contenedores, search, estok_id=None):
    """
    Ids (str) de TODOS los contenedores que coinciden por su propia etiqueta.

    Une los tres criterios en memoria (nombre / descripción / QR) con la
    coincidencia por objeto espejo y devuelve un set listo para la poda del
    árbol. Sin término de búsqueda devuelve un set vacío: la poda sin filtros
    no debe alterarse.
    """
    termino = normalizar_termino_busqueda(search)
    if not termino:
        return set()
    ids = {
        str(contenedor.pk)
        for contenedor in (contenedores or [])
        if contenedor is not None
        and contenedor_coincide_por_etiqueta(contenedor, termino)
    }
    ids |= ids_contenedor_por_espejo(estok_id, termino)
    return ids
