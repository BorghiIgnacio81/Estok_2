"""
Estado ESTRUCTURADO de un QR escaneado (trazabilidad de elementos eliminados).

    GET /api/qr/?id=<uuid>&tipo=contenedor|objeto
    GET /api/qr/?qr_data=<contenido del QR>        ← mismo parser que el escáner
    GET /api/qr/estado/?…                          ← alias del anterior

RESPUESTAS
    200  { "status": "eliminado", "nombre_original": …, "fecha_eliminacion": …,
           "eliminado_por": "Ygumy44", "tipo_entidad": … }
    404  { "status": "no_encontrado", "entidad_id": … }
    400  { "status": "error", "error": … }         ← falta el id/QR

El frontend consulta este endpoint cuando la ficha del contenedor/objeto ya
no existe (404): un QR huérfano es una etiqueta impresa de algo que se borró.
La lógica de lectura vive en services/qr_eliminados.py (única fuente).
"""

from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from ...services.qr_eliminados import (
    TIPO_CONTENEDOR,
    TIPO_OBJETO,
    estado_qr_eliminado,
    referencia_de_qr,
)
from ..tenant_activo import estok_id_de_request

_TIPOS_VALIDOS = (TIPO_CONTENEDOR, TIPO_OBJETO)


class EstadoQrView(APIView):
    """
    Traduce el QR escaneado a su estado de trazabilidad en el inventario.

    Requiere autenticación JWT (como el resto de la API) y acota la búsqueda
    al Estok activo del header `X-Estok-Id`.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        tipo = (request.query_params.get('tipo') or '').strip().lower() or None
        if tipo not in _TIPOS_VALIDOS:
            tipo = None

        entidad_id = (request.query_params.get('id') or request.query_params.get('referencia') or '').strip()
        qr_data = request.query_params.get('qr_data')

        if not entidad_id and qr_data:
            tipo_qr, entidad_id = referencia_de_qr(qr_data)
            tipo = tipo or tipo_qr

        if not entidad_id:
            return Response(
                {
                    'status': 'error',
                    'error': "Debes proporcionar 'id', 'referencia' o 'qr_data'.",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        estado = estado_qr_eliminado(
            entidad_id,
            tipo_entidad=tipo,
            estok_id=estok_id_de_request(request),
        )
        if estado is None:
            return Response(
                {'status': 'no_encontrado', 'entidad_id': entidad_id},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(estado)
