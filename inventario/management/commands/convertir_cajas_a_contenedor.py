"""
CONVERSIÓN DE CAJAS EXISTENTES · Objeto declarado caja → Contenedor (tipo CAJA).

QUÉ CORRIGE
    Las cajas registradas SÓLO como Objeto (`es_contenedor=True`, CAJA LLENA /
    lote en foto, categoría «Cajas y Contenedores» o rótulo «Caja …») nunca
    recibieron su registro físico en `Contenedor`: se listaban como un objeto
    más del inventario y NO podían alojar elementos (todo destino de suelta del
    motor espacial resuelve la FK `Contenedor`).

    Este comando recorre el inventario del Estok y materializa el Contenedor de
    cada caja pendiente con la MISMA regla que el alta
    (`services.contenedor_de_caja_objeto.asegurar_contenedor_de_caja`):

      · `tipo='CAJA'` forzado (móvil, `declarado_movible=True`),
      · `espacio_unico=True` (recibe objetos de forma directa),
      · `esta_llena` / `cantidad_objetos_lote` copiados del lote en foto,
      · el Objeto queda como espejo de dualidad del Contenedor
        (`especificaciones.es_espejo_contenedor` + FK `contenedor`), así la caja
        se lista UNA sola vez, en la columna «📦 Cajas y Muebles».

    NO toca geometría (`ui_*`), jerarquías existentes ni el contenido de las
    cajas: sólo crea el espacio que faltaba y enciende la marca de dualidad.
    Los espejos de muebles y las cajas ya materializadas quedan intactos.

USO
    python manage.py convertir_cajas_a_contenedor            # informe (no escribe)
    python manage.py convertir_cajas_a_contenedor --apply    # aplica los cambios
    python manage.py convertir_cajas_a_contenedor --apply --estok <UUID>

    Idempotente: una segunda ejecución informa 0 cajas pendientes.
"""

from django.core.management.base import BaseCommand
from django.db import transaction
from django.db.models import Q

from inventario.models import Contenedor, Objeto
from inventario.services.contenedor_de_caja_objeto import (
    CLAVE_CONTENEDOR_CAJA,
    asegurar_contenedor_de_caja,
    tiene_contenedor_de_caja,
)

# Mismos patrones ORM que `marcar_cajas_contenedor` / `taxonomia_contenedor`:
# `__iregex` está soportado por PostgreSQL y por el SQLite de desarrollo.
PATRON_PREFIJO_CAJA = r'^\s*cajas?'
PATRON_CATEGORIA_CAJA = r'^cajas?\s*(?:y|/)\s*contenedores?$'

# Cuántos rótulos se listan en el informe (el resto se resume en un conteo).
ETIQUETA_MUESTRA = 25


class Command(BaseCommand):
    help = (
        'Crea el Contenedor (tipo CAJA) de todo Objeto declarado caja y lo deja '
        'como su espejo de dualidad, para que la caja pueda recibir objetos.'
    )

    def add_arguments(self, parser):
        parser.add_argument(
            '--apply',
            action='store_true',
            help='Escribe los cambios (sin esta bandera sólo informa).',
        )
        parser.add_argument(
            '--estok',
            default=None,
            help='Limita la conversión a un Estok (UUID).',
        )

    # ------------------------------------------------------------------ filtros
    @staticmethod
    def _objetos_declarados(estok_id):
        """
        Objetos activos que declaran ser caja (marca, lote en foto, categoría o
        rótulo). La regla fina la re-valida
        `contenedor_de_caja_objeto.asegurar_contenedor_de_caja`.
        """
        qs = Objeto.objects.select_related(
            'ubicacion', 'contenedor', 'estok',
        ).filter(deleted_at__isnull=True)
        if estok_id:
            qs = qs.filter(estok_id=estok_id)
        return qs.filter(
            Q(es_contenedor=True)
            | Q(esta_llena=True)
            | Q(nombre__iregex=PATRON_PREFIJO_CAJA)
            | Q(categoria__nombre__iregex=PATRON_CATEGORIA_CAJA)
        ).order_by('nombre')

    def _informar(self, titulo, nombres):
        """Encabezado + rótulos afectados (recortados a ETIQUETA_MUESTRA)."""
        self.stdout.write(f'\n=== {titulo} ({len(nombres)})')
        for nombre in nombres[:ETIQUETA_MUESTRA]:
            self.stdout.write(f'   - {nombre}')
        if len(nombres) > ETIQUETA_MUESTRA:
            self.stdout.write(f'   ... y {len(nombres) - ETIQUETA_MUESTRA} mas')

    # ------------------------------------------------------------------- handle
    def handle(self, *args, **options):
        aplicar = options['apply']
        estok_id = options['estok']

        pendientes = [
            objeto
            for objeto in self._objetos_declarados(estok_id)
            if not tiene_contenedor_de_caja(objeto)
        ]
        self._informar(
            'CAJAS a materializar como Contenedor (tipo CAJA)',
            [o.nombre for o in pendientes],
        )

        creadas = 0
        fallidas = []
        if aplicar and pendientes:
            for objeto in pendientes:
                # Cada caja se materializa en su propia transacción: un registro
                # con datos incompletos no puede abortar el resto del inventario.
                try:
                    with transaction.atomic():
                        contenedor = asegurar_contenedor_de_caja(objeto)
                    if contenedor is None:
                        fallidas.append(objeto.nombre)
                    else:
                        creadas += 1
                except Exception as exc:  # noqa: BLE001 - informado al operador
                    fallidas.append(f'{objeto.nombre} ({exc})')

        # ------------------------------------------------------- VERIFICACIÓN
        cajas_materializadas = Contenedor.objects.filter(
            id__in=list(
                Objeto.objects.filter(
                    especificaciones__has_key=CLAVE_CONTENEDOR_CAJA,
                ).values_list('contenedor_id', flat=True)
            )
        )
        self.stdout.write(
            f'\nCajas con Contenedor materializado: {cajas_materializadas.count()}'
        )

        if fallidas:
            self._informar('NO se pudieron convertir (revisar datos)', fallidas)

        if not aplicar:
            self.stdout.write(self.style.WARNING(
                '\nDRY RUN: no se escribio nada. Reejecuta con --apply.'
            ))
        elif not pendientes:
            self.stdout.write(self.style.SUCCESS(
                '\nOK: no hay cajas pendientes, todas tienen su Contenedor.'
            ))
        else:
            self.stdout.write(self.style.SUCCESS(
                f'\nOK: {creadas} caja(s) convertidas a Contenedor tipo CAJA.'
            ))
