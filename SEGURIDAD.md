# Seguridad — qué cambió y por qué

Este documento explica, hallazgo por hallazgo, qué se corrigió en esta
versión del código y por qué. Está pensado para que lo puedas defender
en una revisión o auditoría, no solo para que "confíes" en que ya está
arreglado.

> **Actualización:** después de la primera entrega apareció "No se
> encontró tu perfil" al iniciar sesión con cuentas ya registradas. La
> causa y el arreglo están documentados en la §7 (al final) — en resumen,
> faltaba el `CREATE TABLE` de `estudiantes`/`notifications`/`audit_logs`
> (nunca existió en el zip original, se asumía que ya existían) y las
> funciones que dependían de esas tablas no eran tolerantes a que
> fallaran. Ya está corregido en este zip; si ya habías aplicado las
> migraciones anteriores, ve directo a la §7 para el paso de recuperación.

---

## 1. Las 3 vulnerabilidades marcadas explícitamente en el código original

### 1.1 IDOR de lectura y escritura — `app/dashboard/perfil/[id]/page.tsx`
**Antes:** cualquier usuario autenticado podía ver y editar el expediente
académico (índice, créditos, estado) de cualquier estudiante cambiando el
número en la URL, sin ningún chequeo de rol ni de propiedad.

**Ahora, en dos capas independientes:**
- `proxy.ts` bloquea la ruta `/dashboard/perfil/<id>` para cualquier rol
  que no sea Admin o Docente, a nivel de red, antes de que la página
  cargue.
- La política RLS `estudiantes_select_staff` / `estudiantes_update_admin`
  (`supabase/migrations/0002_estudiantes.sql`) hace cumplir lo mismo
  **en la base de datos**. Aunque alguien se salte por completo la UI y
  llame a Supabase directo con el anon key (que es público, viaja en el
  bundle de JS), Postgres le niega la fila.
- Dentro de esos roles: Docente ve el expediente en solo lectura; solo
  Admin puede guardar cambios académicos.

**Decisión de diseño que quiero que revises:** en el esquema original no
existe una relación 1 a 1 entre el `id` de un Estudiante logueado y una
fila de `estudiantes` (es un padrón que administra Registraduría, no un
espejo del login). Por eso el control de acceso quedó por **rol**
(Admin/Docente), no por "¿es mi propio registro?". Si en tu diseño real
sí debería existir esa relación 1:1, dímelo y lo ajustamos.

### 1.2 XSS almacenado — bio del estudiante
**Antes:** la bio se renderizaba con `dangerouslySetInnerHTML` sin
sanitizar — un `<img src=x onerror=...>` guardado ahí se ejecutaba en el
navegador de cualquiera que abriera ese perfil, incluido un Admin.

**Ahora:** la bio se renderiza como texto plano (React la escapa
automáticamente). No se agregó un sanitizador tipo DOMPurify a propósito:
para un campo de bio no hay necesidad real de permitir HTML, y no
permitirlo en absoluto elimina la clase de vulnerabilidad en vez de
intentar filtrarla parcialmente. Si en algún momento necesitas texto
enriquecido de verdad (negritas, links), avísame y lo agregamos con
sanitización explícita.

### 1.3 Inyección SQL — buscador de `adm-estudiantes`
**Antes:** el buscador llamaba a una función de Postgres
(`buscar_estudiantes_vulnerable`) que armaba el SQL concatenando el texto
de búsqueda directamente en la sentencia.

**Ahora:** `buscar_estudiantes` (`supabase/migrations/0002_estudiantes.sql`)
recibe `termino` como **parámetro tipado de la función** — Postgres lo
trata como un valor vinculado, nunca como texto que se reinterpreta como
SQL. No hay forma de "escapar" el filtro con el propio `termino`, sin
importar qué caracteres traiga.

---

## 2. El cambio más grande: autenticación real

Esto no estaba marcado como "vulnerable a propósito" en el código, pero
era la causa raíz de casi todo lo demás: la app no usaba Supabase Auth.
Tenía su propia tabla `users` con `password_hash`, y el login comparaba
la contraseña **en el navegador**, en texto plano.

| Antes | Ahora |
|---|---|
| `password_hash` guardado en texto plano | Supabase Auth hashea con bcrypt, nunca lo tocamos |
| Login compara contraseña en el cliente | `supabase.auth.signInWithPassword` — la verificación ocurre en el servidor de Auth |
| Sesión completa (con `password_hash`) en `localStorage` | Sesión en cookies `httpOnly` (via `@supabase/ssr`); un XSS que lea `localStorage` no encuentra nada útil |
| Sin `auth.uid()` real → RLS no podía aplicarse de forma confiable | Cada fila puede protegerse con `auth.uid()` |
| Protección de rutas solo con `useEffect` en el cliente (cosmética) | `proxy.ts` valida la sesión del lado del servidor antes de servir `/dashboard/*` |

La tabla `users`/`users_pending` se reemplazó por `profiles`
(`supabase/migrations/0001_profiles.sql`), 1 fila por usuario de
`auth.users`, con `estado`: `pendiente` → `activo` / `rechazado` /
`suspendido`. Un trigger (`handle_new_user`) crea el `profile`
automáticamente al registrarse, siempre en `pendiente` — nadie entra sin
aprobación manual de un Admin, ni siquiera manipulando la llamada a
`signUp` directamente.

**No hay forma de migrar los `password_hash` viejos** a Supabase Auth por
SQL — es una limitación real, no un descuido: Auth necesita re-hashear la
contraseña real a través de su propio flujo. El detalle de qué hacer con
usuarios existentes está en `supabase/README.md`.

---

## 3. Hallazgos adicionales (no estaban en tu lista original)

Encontré estos revisando el código completo — te los marco aparte porque
no los pediste explícitamente, pero son del mismo tipo de problema que
los otros tres:

- **`/dashboard` (el home) exponía el padrón completo de estudiantes a
  cualquier rol.** Es la página a la que llega *cualquiera* al iniciar
  sesión (Estudiante, Docente o Admin comparten esa ruta según
  `Sidebar.tsx`), y mostraba la tabla completa de índices/créditos/estado
  de todos los estudiantes, con botón de "suspender", sin ningún chequeo
  de rol. Cualquier Estudiante que iniciara sesión veía de entrada los
  datos académicos de sus compañeros. Corregido: el contenido ahora se
  ramifica por rol (`app/dashboard/page.tsx`); Admin conserva el panel
  completo, Docente/Estudiante ven un resumen sin datos de terceros.
- **Credenciales demo visibles en la pantalla de login**
  (`admin@tecnovida.edu / admin123`, etc.). Es exposición de información
  innecesaria en una pantalla pública — la quité.
- **Rol autodeclarado en el registro.** El formulario ya limitaba las
  opciones a Estudiante/Docente (no se puede pedir Admin desde la UI),
  pero si alguien llama a `supabase.auth.signUp` directamente (saltándose
  el formulario) y manda `role: 'Admin'` en la metadata, nada en el
  cliente lo impedía. Lo bloqueé también del lado del servidor: el
  trigger `handle_new_user` fuerza el rol a Estudiante salvo que
  explícitamente venga `'Docente'` — un `'Admin'` inventado se ignora
  siempre, sin importar por dónde llegue la solicitud.

---

## 4. Endurecimiento general

- **Headers de seguridad** (`next.config.ts`): CSP, `X-Frame-Options:
  DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`,
  `Strict-Transport-Security`, `Permissions-Policy`. Verificado con una
  petición real que sí llegan en la respuesta HTTP — pero la CSP es un
  punto de partida razonable, no una garantía: pruébala en el navegador
  con tu build real antes de confiar en ella (ver nota en el propio
  archivo).
- **Integridad del log de auditoría:** antes, cualquier fila de
  `audit_logs` la insertaba el cliente directamente — un atacante podía
  omitir, duplicar o falsificar a nombre de quién fue una acción. Ahora
  un trigger (`audit_logs_force_identity`) reemplaza el `user_email` por
  la identidad real tomada del JWT en cada insert, y el login exitoso lo
  registra un trigger sobre `auth.users`, no el cliente. Solo Admin puede
  *leer* la tabla (antes era pública para cualquier fila).
- **Aprobar/rechazar cuentas** pasó de ser 4 escrituras sueltas desde el
  cliente a una sola función RPC (`aprobar_usuario`/`rechazar_usuario`)
  que valida el rol Admin del lado del servidor y hace todo en una
  transacción.
- **Fuerza bruta en login:** al migrar a Supabase Auth, el rate limiting
  de intentos de login lo maneja GoTrue de forma nativa — ya no depende
  de nuestro código. Si quieres una capa extra, Supabase Auth soporta
  CAPTCHA (hCaptcha/Turnstile) vía el parámetro `captchaToken` en
  `signInWithPassword`/`signUp`; no lo agregué porque requiere que crees
  una cuenta con el proveedor de CAPTCHA que elijas, algo que no puedo
  provisionar por ti.

### Dependencias (`npm audit`)
Verificado con `npm install` + `npm audit` real, antes y después:

| Paquete | Antes | Ahora |
|---|---|---|
| `next` | 16.2.6 (vulnerable) | `^16.3.0` |
| `postcss` (transitivo) | ≤8.5.22 (XSS, path traversal) | `^8.5.25` (override) |
| `sharp` (transitivo) | <0.35.0 (CVEs de libvips) | `^0.35.3` (override) |
| `xlsx` | 0.18.5 — prototype pollution + ReDoS | **sin cambio, ver abajo** |

**`xlsx` queda pendiente a propósito.** SheetJS dejó de publicar
versiones parchadas en el registro de npm — la única forma de arreglarlo
es instalar directo desde su CDN:
```bash
npm install xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz --save
```
No lo apliqué yo mismo porque mi entorno de red no tiene acceso a
`cdn.sheetjs.com` para verificar que la instalación funciona — no quise
meter una dependencia rota a ciegas. **El riesgo real hoy es acotado:**
tu uso actual de `xlsx` es solo de *exportación* (`json_to_sheet` /
`writeFile`), no lee archivos subidos por usuarios, y el aviso oficial de
SheetJS dice explícitamente que los flujos que no leen archivos
arbitrarios no están afectados por la vulnerabilidad de prototype
pollution. Si más adelante agregan una función de "importar estudiantes
desde Excel", corre el comando de arriba **antes** de escribir esa
función.

---

## 5. Lo que no pude verificar (limitaciones honestas)

- **No tengo acceso a tu proyecto real de Supabase** (no venía ninguna
  `.env` en el zip, correctamente — está en `.gitignore`). Todo el SQL
  de `supabase/migrations/` está escrito y revisado, pero no lo corrí
  contra una base de datos real. Pruébalo primero en un proyecto de
  desarrollo, no directo en producción.
- **La CSP no se probó en un navegador real** contra la app corriendo
  con Supabase de verdad — sí verifiqué que el header llega correcto en
  la respuesta HTTP (`curl` contra un build real), pero no que ninguna
  librería (recharts, lucide-react) choque con ella en el navegador.
- Sí verifiqué con un build real (`next build` + `next start` +
  peticiones HTTP de verdad) que: la app compila sin errores de
  TypeScript, `proxy.ts` efectivamente redirige a `/login` una petición
  sin sesión a `/dashboard`, y los headers de seguridad llegan en la
  respuesta.
- **No audité línea por línea el resto de las pantallas** (matrícula,
  calificaciones, horario, pagos, etc.) — no tenían nada marcado como
  vulnerable y su patrón de acceso a Supabase es el mismo que ya corregí
  en el resto de la app, así que quedan cubiertas por las mismas
  políticas RLS, pero no les hice una revisión dedicada.

---

## 6. Próximos pasos (en orden)

1. Lee `supabase/README.md` y aplica `0000` a `0004` en un proyecto de
   Supabase de prueba (en ese orden).
2. Sigue `0005_bootstrap_primer_admin.sql` para activar tu primera cuenta
   Admin.
3. Copia `.env.example` a `.env.local` con las credenciales de ese
   proyecto de prueba.
4. `npm install && npm run dev`, y verifica manualmente el checklist del
   final de `supabase/README.md` (registro → queda pendiente, login →
   genera log, aprobar/rechazar funciona solo como Admin).
5. Decide qué hacer con los usuarios de la tabla `users` vieja (recrear
   vía Admin API o pedirles que se registren de nuevo).
6. Cuando todo lo anterior funcione en el proyecto de prueba, repite
   contra el proyecto real y recién ahí planea las pruebas de seguridad.

---

## 7. Corrección: "No se encontró tu perfil" al iniciar sesión

Esto pasó después de la primera entrega. Vale la pena explicarlo
completo porque el problema no fue que hicieras algo mal — fue un vacío
real en lo que te di.

**Qué significa el mensaje:** la contraseña era correcta (Supabase Auth
la validó) pero no existía una fila correspondiente en `profiles`.

**Causa raíz:** el zip original de TecnoVida nunca incluyó el
`CREATE TABLE` de `estudiantes`, `notifications` ni `audit_logs` — en
ningún `.sql`, en ninguna parte. El código simplemente asumía que esas
tablas ya existían en el Supabase donde se desarrolló originalmente. Mis
migraciones (`0002`–`0004`) heredaron esa misma suposición: solo les
agregan RLS y funciones, nunca las crean. Si aplicaste esto sobre un
proyecto de Supabase nuevo (que es justo lo que te indiqué hacer para
probar), esas tablas no existían, y esto rompía dos cosas a la vez:

1. El trigger `handle_new_user` (el que crea tu fila en `profiles` al
   registrarte) también insertaba en `audit_logs` como parte de la misma
   transacción. Si `audit_logs` no existe, esa inserción falla — y como
   estaba sin protección, ese fallo revertía TODO: el insert en
   `profiles` y hasta el propio registro en `auth.users`. Cualquier
   cuenta que se haya registrado en ese estado quedó con contraseña
   válida pero sin perfil.
2. Lo mismo aplicaba a `aprobar_usuario`/`rechazar_usuario` (dependían
   de `notifications`/`audit_logs` sin protección) y al login exitoso
   (dependía de `audit_logs` sin protección).

**Qué cambié:**
- `supabase/migrations/0000_tablas_base.sql` (nuevo): crea las 3 tablas
  con `if not exists` — si ya las tenías, no hace nada; si no, las
  reconstruye con las columnas que el código realmente usa.
- Los inserts "secundarios" (`audit_logs`, `notifications`) dentro de
  `handle_new_user`, `log_successful_login`, `aprobar_usuario` y
  `rechazar_usuario` ahora están envueltos en `begin...exception when
  others then null...end` — un problema en esas tablas ya no puede
  volver a tumbar el registro, el login ni la aprobación de cuentas.
- `lib/auth-context.tsx`: antes ignoraba en silencio el `error` real de
  la consulta a `profiles` y siempre mostraba el mismo mensaje genérico.
  Ahora lo distingue y lo deja en la consola del navegador — si esto
  vuelve a pasar por otra causa, vas a ver el motivo real ahí, no un
  mensaje ciego.
- `supabase/migrations/0006_backfill_perfiles_faltantes.sql` (nuevo):
  script de recuperación para las cuentas que ya quedaron sin perfil por
  este bug — crea la fila de `profiles` que les faltaba, sin tocar nada
  más. Instrucciones en `supabase/README.md`.

**Qué tienes que hacer ahora:** vuelve a correr `0000`–`0004` (son
seguros de repetir) y después `0006`. El detalle paso a paso está en
`supabase/README.md`, sección "Si ves 'No se encontró tu perfil'".
