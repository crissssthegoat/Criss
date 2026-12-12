# TecnoVida — Hardened academic management system

**English** | [Español](#español)

TecnoVida is an academic management system (students, teachers, enrollment, grades, attendance, reports) built with **Next.js 16 (App Router)** and **Supabase (Auth + Postgres with Row Level Security)**.

This repository is a **security case study**: it is the hardened version of an original codebase that contained several deliberately marked vulnerabilities. [`SEGURIDAD.md`](./SEGURIDAD.md) documents, finding by finding, what was wrong, how it was fixed, and what could not be verified. *(Written in Spanish; an English summary is below.)*

## What it demonstrates

| Original problem | Fix in this repo |
|---|---|
| IDOR on student records (any logged-in user could read/edit any record by changing the URL id) | Route-level access control in `proxy.ts` **plus** database-level RLS policies, so the rule holds even if the UI is bypassed and Supabase is called directly with the public anon key |
| Stored XSS in the student bio (`dangerouslySetInnerHTML` without sanitizing) | Bio rendered as plain text (React escapes it), which removes the vulnerability class instead of filtering it; plus a strict Content-Security-Policy (no inline scripts in production) |
| SQL injection in the student search (a Postgres function that concatenated the search text into SQL) | `buscar_estudiantes` takes the term as a typed function parameter, so it is always a bound value and never reinterpreted as SQL |
| Custom `users` table with plaintext `password_hash`, password compared in the browser, full session in `localStorage` | Supabase Auth (bcrypt, server-side verification), `httpOnly` cookie sessions via `@supabase/ssr`, validated on the server by `proxy.ts`; new accounts start as `pendiente` until an Admin approves them |
| No authorization in the database | Versioned SQL migrations with RLS, RPC functions, triggers and audit logging (`supabase/migrations/`) |
| Missing security headers | CSP, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS (`next.config.ts`) |

The key idea is **defense in depth**: the UI is a convenience, the database is the real barrier.

## Known limitations

This project is a learning/reference implementation, not a certified or audited system. Open items are listed honestly in `SEGURIDAD.md` (§5 and §6), including a pending advisory on the `xlsx` dependency. The CSP is a reasonable starting point, not a guarantee, and should be tested in a real browser with your own configuration.

## Getting started

Requirements: Node.js 20+ and a Supabase project (free tier works).

```bash
# 1. Environment variables
cp .env.example .env.local
# fill in NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY

# 2. Database: apply the migrations in supabase/migrations/ in order (0000 → 0006)
#    See supabase/README.md. This step is mandatory: without the RLS
#    policies the app has no real security barrier.

# 3. Install and run
npm install
npm run dev
```

Open http://localhost:3000. For production: `npm run build && npm start`.

## Project structure

```
proxy.ts                 # route-level access control
lib/auth-context.tsx     # session handling (Supabase Auth, no localStorage)
lib/supabase.ts          # browser client
lib/supabase-proxy.ts    # server client used by proxy.ts
supabase/migrations/     # RLS, RPC functions, triggers — read in order
SEGURIDAD.md             # what was fixed and why, finding by finding
```

## Contributing

Issues and pull requests are welcome, especially: translating `SEGURIDAD.md` to English, adding automated tests for the RLS policies, and reviewing the CSP. Please never commit real credentials. If you find a vulnerability, open an issue without exploit details or contact the maintainer directly.

## License

[MIT](./LICENSE)

---

## Español

TecnoVida es un sistema de gestión académica (estudiantes, docentes, matrícula, calificaciones, asistencia, reportes) construido con **Next.js 16 (App Router)** y **Supabase (Auth + Postgres con Row Level Security)**.

Este repositorio es un **caso de estudio de seguridad**: es la versión endurecida de un código original con varias vulnerabilidades marcadas a propósito. [`SEGURIDAD.md`](./SEGURIDAD.md) documenta, hallazgo por hallazgo, qué estaba mal, cómo se corrigió y qué no se pudo verificar.

### Qué demuestra

- **IDOR** en expedientes de estudiantes: control de acceso por ruta en `proxy.ts` más políticas RLS en la base de datos, de modo que la regla se cumple aunque alguien se salte la interfaz.
- **XSS almacenado** en la bio del estudiante: ahora se renderiza como texto plano (React la escapa), más una CSP estricta.
- **Inyección SQL** en el buscador: la función de Postgres recibe el término como parámetro tipado, nunca concatenado.
- **Autenticación real** con Supabase Auth (contraseñas con bcrypt, sesión en cookies `httpOnly`), validada en el servidor; las cuentas nuevas quedan `pendiente` hasta que un Admin las aprueba.
- **Migraciones SQL versionadas** con RLS, funciones RPC, triggers y auditoría.
- **Cabeceras de seguridad**: CSP, X-Frame-Options, HSTS, entre otras.

La idea central es la **defensa en profundidad**: la interfaz es una comodidad; la barrera real es la base de datos.

### Limitaciones conocidas

Es una implementación de referencia y aprendizaje, no un sistema certificado ni auditado. Los pendientes están listados con honestidad en `SEGURIDAD.md` (§5 y §6), incluido un aviso pendiente sobre la dependencia `xlsx`.

### Puesta en marcha

Requisitos: Node.js 20+ y un proyecto de Supabase (el plan gratuito sirve).

1. `cp .env.example .env.local` y completa la URL y la anon key de tu proyecto.
2. Aplica en orden las migraciones de `supabase/migrations/` (de `0000` a `0006`), siguiendo `supabase/README.md`. Es obligatorio: sin RLS la app no tiene una barrera de seguridad real.
3. `npm install` y `npm run dev`, y abre http://localhost:3000.

### Contribuir

Se aceptan issues y pull requests, sobre todo para traducir `SEGURIDAD.md` al inglés, agregar pruebas automáticas de las políticas RLS y revisar la CSP. Nunca subas credenciales reales.

### Licencia

[MIT](./LICENSE)
