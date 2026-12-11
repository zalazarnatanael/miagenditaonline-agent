import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

/**
 * 🔒 LA WEB PROPIA DEL AGENTE ES PARA PROBAR EN LOCAL. Deployado, al agente sólo se entra por la
 * burbuja de la app de reservas, que se presenta con su token OIDC (`agent/channels/eve.ts`). Esta
 * web, con su «Sign in with Vercel», dejaría hablarle al agente —y gastar el AI Gateway— a cualquiera
 * con cuenta de Vercel. Fuera de `next dev` sus páginas y su login contestan 404; las rutas de eve
 * (`/eve/v1/…`), que usa la burbuja, no se tocan.
 */
function isWebChatRoute(pathname: string): boolean {
  return pathname === "/" || pathname === "/s" || pathname.startsWith("/s/") || pathname.startsWith("/api/auth/");
}

export function proxy(request: NextRequest) {
  if (process.env.NODE_ENV !== "development" && isWebChatRoute(request.nextUrl.pathname)) {
    return new NextResponse(null, { status: 404 });
  }
  const routerHost = process.env.VERCEL_URL;
  const forwardedHost = request.headers.get("x-forwarded-host");
  if (process.env.__VERCEL_DEV_RUNNING === "1" && routerHost && forwardedHost !== routerHost) {
    const target = request.nextUrl.clone();
    target.protocol = "http:";
    target.host = routerHost;
    return NextResponse.redirect(target);
  }
  return NextResponse.next();
}
