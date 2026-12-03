"""
Historial de QRs de elementos ELIMINADOS (trazabilidad / soft delete del QR).

PROBLEMA QUE RESUELVE
    Cuando una caja/contenedor se elimina, la fila física desaparece de
    PostgreSQL (`ContenedorViewSet.destroy` borra de verdad) o queda oculta
    (`Objeto.delete` es soft delete con `deleted_at`). La etiqueta QR, en
    cambio, sigue pegada en la caja física. Al escanearla, el backend sólo
    podía responder «no se encontró»: el operador quedaba sin saber QUÉ era la
    caja, CUÁNDO se eliminó y QUIÉN la eliminó.

REGLA
    Este modelo NO es un espejo del inventario: es una LÍNEA DE AUDITORÍA
    inmutable (sólo INSERT desde la API, nunca UPDATE/DELETE de negocio) con
    `nombre_original`, `tipo_entidad`, `fecha_eliminacion` y `eliminado_por`
    (username del operador, ej. «Ygumy44»). El escaneo consulta acá cuando el
    id del QR ya no existe y devuelve `status: 'eliminado'`
    (ver `inventario/services/qr_eliminados.py`, única fuente de verdad).

    `estok_id` se guarda como UUID suelto (NO como FK): si algún día se borra
    el Estok, la línea de auditoría debe sobrevivir. La membresía se valida en
    la vista con el header `X-Estok-Id` antes de exponer el registro.
"""
from .base import (
    models,
    timezone,
    uuid,
)


class QrEliminado(models.Model):
    """
    Línea de auditoría del QR de una caja/contenedor/objeto ya eliminado.

    El `entidad_id` es el MISMO UUID que viaja impreso en el QR
    (…?contenedor=<uuid> · …/contenedores/<uuid>), así que el escaneo puede
    resolver la trazabilidad sin ninguna tabla intermedia.
    """

    TIPO_CONTENEDOR = 'contenedor'
    TIPO_OBJETO = 'objeto'
    TIPOS = [
        (TIPO_CONTENEDOR, 'Caja / Contenedor'),
        (TIPO_OBJETO, 'Objeto'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    entidad_id = models.UUIDField(
        db_index=True,
        verbose_name="ID del elemento eliminado",
        help_text="UUID que viaja impreso en el QR (contenedor u objeto).",
    )
    tipo_entidad = models.CharField(
        max_length=20,
        choices=TIPOS,
        verbose_name="Tipo de entidad",
        help_text="Contenedor (caja/mueble/estante) u objeto del inventario.",
    )
    nombre_original = models.CharField(
        max_length=200,
        verbose_name="Nombre original",
        help_text="Nombre que tenía el elemento al momento de eliminarse.",
    )
    ubicacion_original = models.CharField(
        max_length=200,
        blank=True,
        verbose_name="Ubicación al eliminar",
        help_text="Habitación/espacio donde estaba el elemento cuando se eliminó.",
    )
    fecha_eliminacion = models.DateTimeField(
        auto_now_add=True,
        verbose_name="Fecha de eliminación",
    )
    eliminado_por = models.CharField(
        max_length=150,
        blank=True,
        verbose_name="Eliminado por (username)",
        help_text=(
            "Username del usuario que ejecutó la eliminación (ej. «Ygumy44»). "
            "Se guarda como texto para conservar la trazabilidad aunque el "
            "usuario se elimine después."
        ),
    )
    estok_id = models.UUIDField(
        null=True,
        blank=True,
        db_index=True,
        verbose_name="Estok",
        help_text="Estok activo al eliminar (UUID suelto: sobrevive al borrado del Estok).",
    )

    class Meta:
        verbose_name = "QR de elemento eliminado"
        verbose_name_plural = "Historial de QRs eliminados"
        ordering = ['-fecha_eliminacion']
        constraints = [
            models.UniqueConstraint(
                fields=['entidad_id', 'tipo_entidad'],
                name='uq_qr_eliminado_entidad',
            ),
        ]

    def __str__(self):
        return f"{self.nombre_original} ({self.tipo_entidad}) · {self.fecha_eliminacion:%d/%m/%Y}"

    @property
    def fecha_eliminacion_local(self):
        """Fecha de eliminación en la zona horaria del servidor (nunca naive)."""
        if timezone.is_naive(self.fecha_eliminacion):
            return self.fecha_eliminacion
        return timezone.localtime(self.fecha_eliminacion)
