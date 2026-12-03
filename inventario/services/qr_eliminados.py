"""
Trazabilidad de los QRs de elementos ELIMINADOS — ÚNICA FUENTE DE VERDAD.

Escritura (cuando se elimina):
    · `registrar_contenedores_eliminados()`  ← `ContenedorViewSet.destroy`
    · `registrar_objeto_eliminado()`         ← `Objeto.delete` (soft delete)

Lectura (cuando se escanea un QR huérfano):
    · `estado_qr_eliminado()` → payload estructurado `status: 'eliminado'`
      consumido por `GET /api/qr/` y por `GET /api/contenedores/escanear/`.

Contrato del payload (lo pinta el modal del escáner):
    {
      "status": "eliminado",
      "entidad_id": "<uuid del QR>",
      "tipo_entidad": "contenedor" | "objeto",
      "nombre_original": "Caja 4",
      "ubicacion_original": "Depósito",
      "fecha_eliminacion": "2026-12-03T20:35:00-03:00",
      "eliminado_por": "Ygumy44"
    }

Ninguna función lanza por datos faltantes: si no hay registro devuelven
`None` y la vista responde `status: 'no_encontrado'`.
"""

import json
import re

from ..models import QrEliminado

__all__ = [
    'TIPO_CONTENEDOR',
    'TIPO_OBJETO',
    'username_de',
    'registrar_contenedores_eliminados',
    'registrar_objeto_eliminado',
    'registrar_qr_eliminado',
    'buscar_qr_eliminado',
    'estado_qr_eliminado',
    'referencia_de_qr',
]

TIPO_CONTENEDOR = QrEliminado.TIPO_CONTENEDOR
TIPO_OBJETO = QrEliminado.TIPO_OBJETO

# Tope de los CharField del historial (nombre de la caja / de la habitación).
_MAX_NOMBRE = 200
_MAX_USUARIO = 150

# Mismo universo de formatos que `frontend/src/lib/qrComun.ts:extraerReferenciaQr`
# (URL de la API, URL de ficha, JSON y UUID plano).
_PATRON_QUERY_CONTENEDOR = re.compile(r'[?&]contenedor=([a-f0-9-]+)', re.IGNORECASE)
_PATRON_RUTA = re.compile(r'/(contenedores|objetos)/([a-f0-9-]{36})', re.IGNORECASE)
_PATRON_UUID = re.compile(r'^[0-9a-f-]{36}$', re.IGNORECASE)


def referencia_de_qr(qr_data):
    """
    Extrae `(tipo_entidad, uuid)` del contenido de un QR escaneado.

    `tipo_entidad` puede ser `None` cuando el formato no lo declara (UUID
    plano): en ese caso la búsqueda del historial prueba ambos tipos.
    Devuelve `(None, None)` si el texto no es un QR del inventario.
    """
    dato = str(qr_data or '').strip()
    if not dato:
        return None, None

    por_query = _PATRON_QUERY_CONTENEDOR.search(dato)
    if por_query:
        return TIPO_CONTENEDOR, por_query.group(1)

    por_ruta = _PATRON_RUTA.search(dato)
    if por_ruta:
        tipo = TIPO_OBJETO if por_ruta.group(1).lower() == 'objetos' else TIPO_CONTENEDOR
        return tipo, por_ruta.group(2)

    try:
        datos = json.loads(dato)
    except (TypeError, ValueError):
        return (None, dato) if _PATRON_UUID.match(dato) else (None, None)

    if isinstance(datos, dict):
        if datos.get('contenedor_id'):
            return TIPO_CONTENEDOR, str(datos['contenedor_id'])
        if datos.get('objeto_id'):
            return TIPO_OBJETO, str(datos['objeto_id'])
        if datos.get('id'):
            return TIPO_CONTENEDOR, str(datos['id'])
    return None, None


def _recortar(valor, maximo, por_defecto=''):
    """Texto limpio y recortado al largo del campo (nunca None)."""
    texto = str(valor or '').strip()
    return (texto or por_defecto)[:maximo]


def username_de(usuario=None) -> str:
    """
    Username del operador que ejecuta la acción.

    Acepta un `User`, el `request` completo o el username en texto. Si no hay
    usuario autenticado (tareas de sistema) devuelve cadena vacía.
    """
    if usuario is None:
        return ''
    if isinstance(usuario, str):
        return _recortar(usuario, _MAX_USUARIO)
    # request → su .user; User → su username directo.
    posible_usuario = getattr(usuario, 'user', None)
    if posible_usuario is not None:
        usuario = posible_usuario
    return _recortar(getattr(usuario, 'username', ''), _MAX_USUARIO)


def registrar_qr_eliminado(
    *,
    entidad_id,
    tipo_entidad,
    nombre_original,
    ubicacion_original='',
    eliminado_por='',
    estok_id=None,
) -> QrEliminado:
    """
    INSERT idempotente de la línea de auditoría.

    Si el QR ya estaba registrado (doble DELETE concurrente, reintento del
    operador) se actualizan los metadatos sin duplicar la línea ni pisar la
    fecha original de eliminación.
    """
    registro, _creado = QrEliminado.objects.update_or_create(
        entidad_id=entidad_id,
        tipo_entidad=tipo_entidad,
        defaults={
            'nombre_original': _recortar(nombre_original, _MAX_NOMBRE, 'Sin nombre'),
            'ubicacion_original': _recortar(ubicacion_original, _MAX_NOMBRE),
            'eliminado_por': _recortar(eliminado_por, _MAX_USUARIO),
            'estok_id': estok_id or None,
        },
    )
    return registro


def registrar_contenedores_eliminados(ids_contenedores, usuario=None, estok_id=None) -> int:
    """
    Registra el QR de cada contenedor a punto de borrarse FÍSICAMENTE.

    Se llama ANTES del `.delete()` (el nombre y la ubicación sólo existen
    hasta ese instante). Devuelve cuántas líneas se registraron.
    """
    from ..models import Contenedor

    ids = [pk for pk in (ids_contenedores or []) if pk]
    if not ids:
        return 0

    eliminado_por = username_de(usuario)
    total = 0
    for contenedor in Contenedor.objects.filter(id__in=ids).select_related('ubicacion'):
        registrar_qr_eliminado(
            entidad_id=contenedor.id,
            tipo_entidad=TIPO_CONTENEDOR,
            nombre_original=contenedor.nombre,
            ubicacion_original=getattr(contenedor.ubicacion, 'nombre', ''),
            eliminado_por=eliminado_por,
            estok_id=estok_id or getattr(contenedor.ubicacion, 'estok_id', None),
        )
        total += 1
    return total


def registrar_objeto_eliminado(objeto, eliminado_por='') -> QrEliminado | None:
    """
    Registra el QR de un OBJETO que acaba de entrar en soft delete.

    Lo llama `Objeto.delete()`: sin este registro, el QR impreso de una caja
    registrada como Objeto (`es_contenedor=True`) quedaría apuntando al vacío.
    """
    if objeto is None or getattr(objeto, 'id', None) is None:
        return None

    ubicacion = getattr(objeto, 'ubicacion', None)
    return registrar_qr_eliminado(
        entidad_id=objeto.id,
        tipo_entidad=TIPO_OBJETO,
        nombre_original=getattr(objeto, 'nombre', ''),
        ubicacion_original=getattr(ubicacion, 'nombre', ''),
        eliminado_por=username_de(eliminado_por),
        estok_id=getattr(objeto, 'estok_id', None),
    )


def buscar_qr_eliminado(entidad_id, tipo_entidad=None, estok_id=None) -> QrEliminado | None:
    """
    Busca la línea de auditoría del QR (por UUID y, opcionalmente, por tipo).

    `estok_id` acota la búsqueda al Estok activo del operador para no exponer
    trazabilidad de otro inquilino; los registros sin Estok (eliminados por
    una tarea de sistema) siguen siendo consultables.
    """
    if not entidad_id:
        return None

    consulta = QrEliminado.objects.filter(entidad_id=entidad_id)
    if tipo_entidad:
        consulta = consulta.filter(tipo_entidad=tipo_entidad)
    if estok_id:
        from django.db.models import Q
        consulta = consulta.filter(Q(estok_id=estok_id) | Q(estok_id__isnull=True))
    return consulta.order_by('-fecha_eliminacion').first()


def estado_qr_eliminado(entidad_id, tipo_entidad=None, estok_id=None) -> dict | None:
    """
    Payload estructurado del QR eliminado (`status: 'eliminado'`) o `None`.

    Es el ÚNICO formato que consume el frontend, tanto en el modal del
    Dashboard como en la página /escanear: una sola forma de leer la
    trazabilidad en todo el sistema.
    """
    registro = buscar_qr_eliminado(entidad_id, tipo_entidad=tipo_entidad, estok_id=estok_id)
    if registro is None:
        return None

    fecha = registro.fecha_eliminacion_local
    return {
        'status': 'eliminado',
        'entidad_id': str(registro.entidad_id),
        'tipo_entidad': registro.tipo_entidad,
        'nombre_original': registro.nombre_original,
        'ubicacion_original': registro.ubicacion_original,
        'fecha_eliminacion': fecha.isoformat() if fecha else None,
        'eliminado_por': registro.eliminado_por,
    }
