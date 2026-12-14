# Moneda preferida del usuario para visualizar precios y totales patrimoniales.

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('inventario', '0047_qr_eliminado_historial'),
    ]

    operations = [
        migrations.AddField(
            model_name='customuser',
            name='moneda_preferida',
            field=models.CharField(
                choices=[
                    ('ARS', 'Peso argentino ($)'),
                    ('USD', 'Dólar estadounidense (US$)'),
                    ('EUR', 'Euro (€)'),
                    ('BRL', 'Real brasileño (R$)'),
                    ('CLP', 'Peso chileno ($)'),
                ],
                default='ARS',
                help_text='Moneda en la que se muestran los precios y totales patrimoniales de la interfaz. Los valores del inventario se guardan en ARS y se convierten para mostrar.',
                max_length=3,
                verbose_name='Moneda preferida',
            ),
        ),
    ]
