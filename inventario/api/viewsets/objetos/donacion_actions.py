"""
Mixin de acciones de DONACIÓN dentro del viewset de Objetos.

Endpoint:

    POST /api/objetos/{id}/despachar_donacion/  → marca la entrega física de un
                                                  objeto donado (Administrador
                                                  Físico), igual que el
                                                  despacho de un envío vendido.

La decisión `donar` y su destino (usuario registrado o tercero/externe) se
persisten con `tomar_decision`; acá vive SOLO el cierre logístico de la
entrega. La lógica de negocio está en services/donacion_service.py (fuente
única, sin duplicarla en el viewset).
"""

from rest_framework import status
from rest_framework.decorators import action
from rest_framework.response import Response

from ....api.tenant_activo import estok_id_de_request
from ....services import descarte_service, donacion_service


class DonacionActionsMixin:
    """Despacho físico de las donaciones del Estok activo."""

    @action(detail=True, methods=['post'], url_path='despachar_donacion')
    def despachar_donacion(self, request, pk=None):
        """
        Marca como DESPACHADA la donación de un objeto (entrega al destinatario).

        POST /api/objetos/{id}/despachar_donacion/

        Exige ser Administrador Físico del Estok: la entrega ocurre en el
        espacio real, igual que el despacho de un envío vendido.
        """
        estok_id = estok_id_de_request(request)
        if not descarte_service.es_administrador_fisico(request.user, estok_id):
            return Response(
                {
                    'error': (
                        'Solo un Administrador Físico del Estok (Encargado de '
                        'Almacén) puede despachar una donación.'
                    )
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        objeto = self.get_object()
        try:
            donacion_service.despachar_donacion(objeto, request.user)
        except ValueError as error:
            return Response({'error': str(error)}, status=status.HTTP_400_BAD_REQUEST)

        return Response({
            'mensaje': (
                f'🎁 La entrega de "{objeto.nombre}" quedó registrada como '
                'despachada.'
            ),
            'despachado_en': (
                objeto.despachado_en.isoformat() if objeto.despachado_en else None
            ),
        })
