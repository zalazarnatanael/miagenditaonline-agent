import { eveChannel } from "eve/channels/eve";
import { localDev, vercelOidc, vercelSubject } from "eve/channels/auth";

/**
 * 🔐 QUIÉN LE PUEDE HABLAR AL AGENTE DEPLOYADO: la app de reservas, y nadie más.
 *
 * La burbuja de la app —el proyecto `peluqueria` de Vercel, en `natanael-zalazars-projects`— le
 * habla al agente por su proxy, que se presenta con el token OIDC de SU proyecto. `vercelOidc()` sin
 * `subjects` acepta sólo los tokens de este mismo proyecto (`miagenditaonline`), así que la app va
 * nombrada acá. Con `environment: "*"` entran su producción, sus previews y su entorno `staging`.
 *
 * 📌 EL `sub` DEL TOKEN LLEVA EL NOMBRE ACTUAL DEL PROYECTO. Si `peluqueria` se renombra, hay que
 *    cambiarlo acá: con el nombre viejo el agente rechaza a la burbuja sin ningún error a la vista
 *    —un 401, y la burbuja dice «El asistente no está disponible»—. `vercelSubject` por lo menos
 *    rechaza al arrancar un nombre mal formado.
 *
 * Sin el login de la web propia (Better Auth, «Sign in with Vercel»): dejaba entrar a cualquiera con
 * cuenta de Vercel. Deployada, esa web está cerrada (`proxy.ts`); en local, `localDev()` deja pasar.
 */
const BOOKING_APP = vercelSubject({ teamSlug: "natanael-zalazars-projects", projectName: "peluqueria", environment: "*" });

export default eveChannel({
  auth: [vercelOidc({ subjects: [BOOKING_APP] }), localDev()],
});
