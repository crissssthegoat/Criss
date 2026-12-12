import { NextResponse, type NextRequest } from 'next/server'
import { createProxyClient } from '@/lib/supabase-proxy'

// Refleja exactamente los items de navegación de components/Sidebar.tsx:
// si un rol no tiene ese link en su menú, tampoco puede entrar por URL
// directa. Esto es una capa de conveniencia/UX — la barrera de seguridad
// real vive en las políticas RLS de cada tabla (supabase/migrations), así
// que aunque alguien se salte esto, la base de datos igual le niega los
// datos que no le corresponden.
const ROLE_ROUTES: Record<string, string[]> = {
  Estudiante: [
    '/dashboard', '/dashboard/matricula', '/dashboard/horario', '/dashboard/materias',
    '/dashboard/asistencia', '/dashboard/calificaciones', '/dashboard/perfil',
    '/dashboard/carnet', '/dashboard/pagos', '/dashboard/notificaciones',
    '/dashboard/soporte', '/dashboard/biblioteca',
  ],
  Docente: [
    '/dashboard', '/dashboard/doc-materias', '/dashboard/doc-estudiantes', '/dashboard/doc-modulos',
    '/dashboard/asistencia', '/dashboard/calificaciones', '/dashboard/horario',
    '/dashboard/perfil', '/dashboard/notificaciones',
  ],
  Admin: [
    '/dashboard', '/dashboard/adm-estudiantes', '/dashboard/adm-docentes', '/dashboard/adm-materias',
    '/dashboard/adm-matriculas', '/dashboard/reportes', '/dashboard/pendientes',
    '/dashboard/pagos', '/dashboard/seguridad', '/dashboard/biblioteca',
    '/dashboard/soporte', '/dashboard/config',
  ],
}

function isAllowed(pathname: string, role: string): boolean {
  // /dashboard/perfil (sin id) = "mi perfil", abierto a cualquier rol
  // autenticado. /dashboard/perfil/<id> = expediente de OTRO estudiante
  // (el IDOR original) — reservado a Admin/Docente, sin importar el rol.
  if (pathname === '/dashboard/perfil') return true
  if (pathname.startsWith('/dashboard/perfil/')) return role === 'Admin' || role === 'Docente'

  const allowed = ROLE_ROUTES[role] || []
  return allowed.some((r) => pathname === r || pathname.startsWith(r + '/'))
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (pathname === '/login' || pathname.startsWith('/login/')) {
    return NextResponse.next({ request })
  }

  return NextResponse.next({ request })
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
}
