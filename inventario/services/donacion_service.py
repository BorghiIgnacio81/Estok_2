"""
Servicio de DONACIÓN de objetos (decisión patrimonial 'donar').

Reglas de negocio que centraliza este módulo (ÚNICA fuente de verdad: la
consumen el modal de donación del frontend, `tomar_decision`, el tablero de
Decisiones y el histórico; no se duplica lógica en viewsets ni serializers):

1. DESTINO REGISTRADO
   `usuario_donacion` apunta a un miembro del Estok. Al confirmar la donación
   el receptor pasa a ser el BENEFICIARIO del objeto (`beneficiario`): la
   propiedad se transfiere dentro de la app y el donante queda como dueño
   original en la trazabilidad.

2. DESTINO EXTERNO (tercero / organisme)
   El destinatario NO tiene cuenta: se guarda como texto plano
   (`destinatario_donacion`, `direccion_donacion`, `email_donacion`) y el modo
   de envío elegido (`modo_envio`): En mano | Paquetería privada.

3. DESPACHO
   `despachar_donacion()` marca la entrega física (solo Administrador Físico,
   igual que el despacho de un envío vendido) reutilizando `despachado_en` /
   `despachado_por`, y evita dobles despachos.
"""

import logging

from django.utils import timezone

from ..models import Membresia, Objeto

logger = logging.getLogger(__name__)

# Decisión patrimonial que representa la donación.
DECISION_DONAR = 'donar'

# Campos del destino de la donación (se limpian al cambiar de decisión).
CAMPOS_DONACION = [
    'usuario_donacion',
    'destinatario_donacion',
    'direccion_donacion',
    'email_donacion',
    'modo_envio',
    'donado_en',
]


# =============================================================================
# Helpers
# =============================================================================

def _texto(valor, limite):
    """Texto normalizado y recortado al largo del campo."""
    return str(valor or '').strip()[:limite]


def modos_envio():
    """Opciones de envío ofrecidas por el modal (serializables)."""
    return [
        {'valor': valor, 'etiqueta': etiqueta}
        for valor, etiqueta in Objeto.MODO_ENVIO_DONACION_CHOICES
    ]


def etiqueta_modo_envio(valor):
    """Etiqueta legible ('En mano' / 'Paquetería privada') o ''."""
    clave = str(valor or '').strip().lower()
    return dict(Objeto.MODO_ENVIO_DONACION_CHOICES).get(clave, '')


def nombre_usuario(usuario):
    """Nombre visible de un usuario (nombre completo → username → email)."""
    if usuario is None:
        return None
    completo = (usuario.get_full_name() or '').strip()
    return completo or usuario.username or usuario.email or None


def _miembro_del_estok(estok_id, usuario_id):
    """
    Usuario del padrón del Estok (o None si no es miembro del inquilinato).

    Se reutiliza `Membresia` (misma fuente que el resto de los permisos): una
    donación NO puede transferir el objeto a alguien ajeno al Estok.
    """
    if not estok_id or not usuario_id:
        return None
    membresia = (
        Membresia.objects.filter(estok_id=estok_id, usuario_id=usuario_id)
        .select_related('usuario')
        .first()
    )
    return membresia.usuario if membresia else None



# =============================================================================
# Destino de la donación
# =============================================================================

def validar_destino(datos, estok_id=None, usuario_actual=None):
    """
    Normaliza el destino enviado por el modal de donación.

    Devuelve `(destino, error)`:
      · destino → dict con los campos del modelo listos para persistir.
      · error   → mensaje listo para mostrar (destino queda en None).

    Pestaña «👤 Usuario registrado» → `usuario_donacion_id` (debe ser miembro
    del Estok y no el propio donante).
    Pestaña «📦 Tercero / Externe» → `destinatario_donacion` obligatorio y
    `modo_envio` obligatorio (En mano | Paquetería privada).
    """
    datos = datos or {}
    usuario_id = str(
        datos.get('usuario_donacion_id') or datos.get('usuario_donacion') or ''
    ).strip()

    if usuario_id:
        usuario = _miembro_del_estok(estok_id, usuario_id)
        if usuario is None:
            return None, 'El usuario elegido no pertenece a este Estok.'
        if usuario_actual is not None and str(getattr(usuario_actual, 'id', '')) == str(usuario.id):
            return None, 'No podés donarte un objeto a vos mismo: elegí otro miembro.'
        return {
            'usuario_donacion': usuario,
            # Se guarda el nombre como rastro documental (aunque la cuenta
            # cambie de nombre o se elimine, la donación queda identificada).
            'destinatario_donacion': _texto(nombre_usuario(usuario), 200),
            'direccion_donacion': _texto(datos.get('direccion_donacion'), 300),
            'email_donacion': _texto(datos.get('email_donacion') or usuario.email, 200),
            'modo_envio': '',
        }, None

    destinatario = _texto(datos.get('destinatario_donacion'), 200)
    if not destinatario:
        return None, (
            'Indicá el nombre del destinatario o de la entidad que recibe la donación.'
        )

    modo = str(datos.get('modo_envio') or '').strip().lower()
    if modo not in dict(Objeto.MODO_ENVIO_DONACION_CHOICES):
        return None, 'Elegí el modo de envío: En mano o Paquetería privada.'

    return {
        'usuario_donacion': None,
        'destinatario_donacion': destinatario,
        'direccion_donacion': _texto(datos.get('direccion_donacion'), 300),
        'email_donacion': _texto(datos.get('email_donacion'), 200),
        'modo_envio': modo,
    }, None


def aplicar_donacion(objeto, datos, estok_id=None, usuario_actual=None):
    """
    Persiste la decisión 'donar' junto con su destino.

    Si el destino es un usuario registrado, TRANSFIERE la propiedad: el
    receptor queda como `beneficiario` del objeto y el donante conserva el
    rol de dueño original (trazabilidad). Lanza `ValueError` con el mensaje
    de validación si el destino no es válido.
    """
    destino, error = validar_destino(
        datos,
        estok_id=estok_id or objeto.estok_id,
        usuario_actual=usuario_actual,
    )
    if error:
        raise ValueError(error)

    objeto.owner_action = DECISION_DONAR
    objeto.donado_en = timezone.now()
    # Una donación nueva arranca SIN despacho (el envío se confirma después).
    objeto.despachado_en = None
    objeto.despachado_por = None
    campos = [
        'owner_action', 'donado_en', 'despachado_en', 'despachado_por', 'updated_at',
    ]

    for campo, valor in destino.items():
        setattr(objeto, campo, valor)
        campos.append(campo)

    if destino['usuario_donacion'] is not None:
        objeto.beneficiario = destino['usuario_donacion']
        campos.append('beneficiario')

    objeto.save(update_fields=campos)
    logger.info(
        "Donación registrada del objeto %s (Estok %s) → %s",
        objeto.id, objeto.estok_id, destino['destinatario_donacion'],
    )
    return objeto


def limpiar_donacion(objeto, guardar=True):
    """
    Borra el destino de la donación (el objeto cambió de decisión).

    El objeto NO pierde otras decisiones: solo se limpian los campos de la
    donación y `donado_en`. Devuelve la lista de campos tocados.

    IMPORTANTE: no revierte `beneficiario`. La transferencia de propiedad al
    usuario registrado fue un acto patrimonial explícito del dueño; deshacerla
    automáticamente al cambiar de decisión borraría un dato que el dueño fijó.
    """
    tocados = []
    for campo in CAMPOS_DONACION:
        actual = getattr(objeto, campo)
        if campo == 'usuario_donacion':
            if actual is not None:
                setattr(objeto, campo, None)
                tocados.append(campo)
            continue
        if actual:
            setattr(objeto, campo, None if campo == 'donado_en' else '')
            tocados.append(campo)

    if tocados and guardar:
        objeto.save(update_fields=tocados + ['updated_at'])
    return tocados



# =============================================================================
# Despacho de la donación
# =============================================================================

def despachar_donacion(objeto, usuario=None):
    """
    Marca como DESPACHADA la donación (entrega física del objeto).

    Mismas reglas que el despacho de un envío vendido: solo Administrador
    Físico (lo valida el endpoint), sin dobles despachos y con auditoría de
    quién lo hizo (`despachado_por`).
    """
    if objeto.owner_action != DECISION_DONAR:
        raise ValueError('Solo se pueden despachar objetos con decisión de Donar.')
    if objeto.despachado_en:
        raise ValueError('La donación de este objeto ya fue despachada.')

    objeto.despachado_en = timezone.now()
    if usuario is not None and getattr(usuario, 'is_authenticated', False):
        objeto.despachado_por = usuario
    objeto.save(update_fields=['despachado_en', 'despachado_por', 'updated_at'])
    logger.info(
        "Donación despachada del objeto %s (Estok %s) por %s",
        objeto.id, objeto.estok_id, getattr(usuario, 'username', 'sistema'),
    )
    return objeto


# =============================================================================
# Consultas (tablero de Decisiones + histórico)
# =============================================================================

def donaciones_del_estok(estok_id=None):
    """
    Objetos con decisión 'donar' del Estok activo (los más recientes primero).

    Alimenta el bloque «🎁 Donaciones» del tablero y del histórico: incluye
    el destino y el estado de despacho para el seguimiento de la entrega.
    """
    qs = (
        Objeto.objects.filter(
            owner_action=DECISION_DONAR,
            deleted_at__isnull=True,
        )
        .select_related(
            'categoria', 'dueno_original', 'beneficiario', 'usuario_donacion',
        )
        .prefetch_related('fotos')
        .order_by('-donado_en', '-updated_at')
    )
    if estok_id:
        qs = qs.filter(estok_id=estok_id)
    return qs


def payload_donacion(objeto):
    """
    Trazabilidad del destino de la donación (payload plano para la UI).

    Lo comparten `payload_objeto_decision` (tablero) y el histórico, así la
    tarjeta, la ficha y el historial muestran EXACTAMENTE los mismos datos.
    """
    return {
        'donado_en': objeto.donado_en.isoformat() if objeto.donado_en else None,
        'usuario_donacion': (
            str(objeto.usuario_donacion_id) if objeto.usuario_donacion_id else None
        ),
        'usuario_donacion_nombre': nombre_usuario(objeto.usuario_donacion),
        'destinatario_donacion': objeto.destinatario_donacion or '',
        'direccion_donacion': objeto.direccion_donacion or '',
        'email_donacion': objeto.email_donacion or '',
        'modo_envio': objeto.modo_envio or '',
        'modo_envio_label': etiqueta_modo_envio(objeto.modo_envio),
        'donacion_despachada': bool(objeto.despachado_en),
    }
