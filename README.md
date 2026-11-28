# Regalos en familia

Web para las listas de regalos de Mamá, Papá, Joaquín y Lydia. Se pega el enlace de un producto, se elige la foto y queda guardado con nombre, precio, tienda y enlace. Las listas se pueden filtrar por precio y tienda, ordenar arrastrando y marcar regalos como reservados sin que los vea la persona a la que van dirigidos.

## Estructura

| Archivo | Para qué sirve |
|---|---|
| `index.html`, `styles.css`, `app.js` | La web (sistema de diseño HRFlow) |
| `config.js` | URL y clave pública de Supabase y correo de la cuenta familiar |
| `manifest.webmanifest`, `icons/` | Instalación en la pantalla de inicio del móvil |
| `vendor/` | Librerías de Supabase y SortableJS (copias locales) |
| `supabase/schema.sql` | Tabla, permisos, tiempo real y almacenamiento de fotos |
| `supabase/functions/extraer-producto/index.ts` | Función que lee la página de la tienda y guarda la foto |

## Cómo funciona

1. La web llama a la función `extraer-producto` con el enlace.
2. La función descarga la página y busca los datos estándar que publican las tiendas (JSON-LD `Product`, Open Graph, etiquetas `<img>`); en tiendas Shopify y en Zara usa además sus endpoints JSON.
3. Al guardar, la función copia la foto elegida al bucket `regalos` de Supabase Storage, para que no dependa de la web de la tienda.

Si una tienda bloquea la lectura automática, se pueden rellenar los datos a mano desde el mismo formulario.

Sin `config.js` relleno, la web arranca en modo demostración con datos de ejemplo.
