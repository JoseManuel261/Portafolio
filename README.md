
# Importar proyectos de GitHub

El dashboard permite seleccionar repositorios de una GitHub App, generar una propuesta con Groq y revisarla antes de guardarla en `projects`. Los tokens de GitHub se cifran en el servidor; la app solo necesita permisos de lectura para `Metadata` y `Contents`. Para la generación, se envían a Groq los nombres, descripciones, temas y lenguajes de los repositorios seleccionados; ni el código fuente ni el README se envían.

## Configuración de GitHub

1. Crea una GitHub App en la cuenta que instalará la app.
2. Configura la URL de callback OAuth como `https://TU-DOMINIO/api/github/callback` y la URL de configuración (Setup URL) como `https://TU-DOMINIO/admin/dashboard`.
3. En **Repository permissions**, asigna `Metadata: Read-only` y `Contents: Read-only`. Desactiva los webhooks.
4. Genera una clave privada para la app. Copia el App ID, Client ID, Client Secret, slug y clave privada en el entorno del servidor.
5. Desde `/admin/dashboard`, autoriza tu cuenta GitHub. Selecciona una instalación existente o instala la app en la cuenta u organización y habilita únicamente los repositorios que quieras importar.

Configura en `.env.local` y en las variables de entorno de Vercel:

- `GITHUB_APP_ID`
- `GITHUB_APP_CLIENT_ID`
- `GITHUB_APP_CLIENT_SECRET`
- `GITHUB_APP_SLUG`
- `GITHUB_APP_PRIVATE_KEY` (PEM; en Vercel puedes usar saltos de línea reales o `\n`)
- `GITHUB_TOKEN_ENCRYPTION_KEY` (genera una clave con `openssl rand -base64 32`)
- `SUPABASE_SERVICE_ROLE_KEY`
- `GROQ_API_KEY` y, opcionalmente, `GROQ_MODEL`

`GROQ_MODEL` es el modelo preferido. Si Groq responde `404` para ese modelo, el servidor intenta automáticamente `openai/gpt-oss-20b` y `openai/gpt-oss-120b`. No existe un alias `latest` estable; estos respaldos evitan que una retirada de modelo rompa inmediatamente el chat o la generación.

No uses prefijo `NEXT_PUBLIC_` en secretos. No compartas la clave privada, el Client Secret, la clave de cifrado ni la service role key. La clave de cifrado debe permanecer estable; cambiarla invalida los tokens ya guardados.

## Base de datos

En una instalación existente, ejecuta [supabase-github-migration.sql](./supabase-github-migration.sql) una sola vez en Supabase SQL Editor. Para una base de datos nueva, ejecuta el esquema completo de [supabase-schema.sql](./supabase-schema.sql).

La tabla `github_connections` no tiene políticas para clientes `anon` o `authenticated`: solo las rutas del servidor, mediante la service role key, pueden leer o cambiar tokens. Los proyectos importados se guardan en la tabla existente `projects`; el orden sugerido por la IA se puede ajustar antes de publicar.
