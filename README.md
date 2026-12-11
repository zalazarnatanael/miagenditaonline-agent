# miagenditaonline

This is an [eve](https://eve.dev) agent bootstrapped with [`eve init`](https://eve.dev/docs/reference/cli#eve-init).

## Getting started

First, run the development server:

```bash
eve dev
```

The development TUI opens an interactive session where you can send messages to your agent.

Start by editing `agent/instructions.md` to define the agent's identity, purpose, tone, and response guidelines. Configure its model and runtime behavior in `agent/agent.ts`.

Add capabilities under `agent/`, including tools, connections, channels, skills, subagents, and schedules. eve reloads your changes as you work.

## Hooks

Seis hooks (`agent/hooks/`) corrigen lo que una regla escrita no alcanzó a garantizar con este modelo:

- **`empty-reply`**: si un turno termina sin texto (pasaba en el 30-37 % de los turnos, casi siempre después de `get_catalog`), le pide al agente que conteste.
- **`booking-links`**: si el agente manda un link que no es, letra por letra, un `bookingUrl` que devolvió `get_slots`, le pide que diga que ese link no sirve y mande el bueno. Los links válidos los anota la herramienta en la sesión (`agent/lib/offered-links.ts`).
- **`slot-times`**: si la respuesta menciona horarios que no salieron de `get_slots`, le pide que llame a `get_slots` y ofrezca sólo lo que devuelva. Pasó en producción (2026-12-10): ofreció profesionales y horarios inventados sin llamar nunca a `get_slots`, y después mandó links inventados. Las horas ofrecidas son las del `t` de los links que devolvió `get_slots`; la regla vive en `agent/lib/times.ts`, compartida con los evals.
- **`professional-names`**: si la respuesta le da a quien atiende un nombre que no devolvió ninguna herramienta (`get_slots`, `get_team` o `get_catalog`), le pide que use los de `get_slots`. Se vio «Juan Cruz» y «Marcos» en producción, «Leo» y «Martina» en los evals, y «<Profesional A>», el marcador de las instrucciones. En los 8 turnos grabados con nombres inventados también había horas o links inventados, y corrigieron primero `slot-times` o `booking-links`: este hook es la red para cuando las horas y el link sean reales y los nombres no. La regla es `unknownNames` (`agent/lib/names.ts`).
- **`unbacked-availability`**: si la respuesta dice «no hay lugar» sin haber consultado `get_slots` (repetir una consulta que vino vacía no cuenta), o promete buscar («ya te busco…») sin llamar a nada, le pide que consulte. Una pregunta («¿te busco un turno?»), o lo que viene después de una, espera a la persona y no es una promesa. Las frases las deciden `findAvailabilityDenials` y `findSearchPromises` (`agent/lib/claims.ts`); el respaldo, `denialIsBacked` (`agent/lib/invented.ts`). eve no permite obligar al modelo a llamar una herramienta: ésta es la red.
- **`tool-call-text`**: si la respuesta trae una llamada a una herramienta escrita en vez de hecha (`<ctrl42>call print(default_api.get_slots(…))`, se vio en la burbuja de la app), le pide que la haga de verdad y conteste. Qué es «una llamada escrita» lo decide `looksLikeToolCall` (`agent/lib/replies.ts`), la misma regla de los evals; la burbuja de la app usa la misma para no mostrarla.

**No bloquean: corrigen.** Un hook de eve corre después de que el texto salió al canal y no puede borrarlo. Lo que hace es arrancar otro turno con `ctx.continue()`, que la persona ve unos segundos después. Para que un link malo ni se vea, el filtro tiene que ir en la pantalla del chat. Esa pantalla también tiene que ocultar el mensaje del hook: llega como un mensaje más, con `source.hook` en su `delivery.admitted`, y en el Web Chat de este repo se ve como una burbuja del usuario.

**Cuántas veces.** Cada hook corrige una vez por mensaje de la persona, y uno puede corregir la corrección de otro: se midió que el turno que arregló una respuesta vacía reenvió un link de afuera. El tope es de 2 correcciones por mensaje entre los seis (`agent/lib/corrections.ts`).

**Uno por turno, para los datos inventados.** Si un turno trae a la vez un link, horarios, nombres o una afirmación inventada, corrige UNO, el de más daño: `booking-links`, después `slot-times`, después `professional-names`, después `unbacked-availability`. Todas sus correcciones terminan pidiendo consultar `get_slots`, y dos para el mismo turno serían dos respuestas de más. Lo decide `inventedData` (`agent/lib/invented.ts`): la usan los cuatro hooks y los evals, así que no pueden separarse.

**Una sola definición.** Qué es un link, cuál se puede mandar y qué es una respuesta vacía viven en `agent/lib/`, y los usan los hooks y los evals. El eval decide si viene una corrección con las mismas funciones, la espera y la suma al turno de la persona.

## El equipo y las fotos

- **`get_team`**: quién atiende en cada sucursal, con lo que cargó en la vidriera de `/reservar` (título, bio, especialidades, años, Instagram), qué servicios hace ahí y cuántas fotos de trabajos tiene. La API lo lee con las mismas funciones que la hoja del local de la página, así que el agente no puede presentar a alguien que la página no muestra.
- **`show_photos`**: le muestra a la persona trabajos de un profesional, fotos de un servicio (la del servicio y los trabajos que el equipo etiquetó con él) o el local.
- **`get_catalog`** trae además qué es, qué incluye y para quién es cada servicio.

**Las fotos las dibuja el chat, no el modelo.** `show_photos` devuelve la galería entera con sus URLs, y el chat la dibuja con esa salida (`app/_components/photo-gallery.tsx`). Al modelo le llega sólo un resumen sin URLs (`toModelOutput`, en `agent/lib/gallery.ts`), así que no puede romperlas ni inventarlas: es la lección de los links de reserva. El costo es que cada pantalla de chat necesita su galería; una que no la tenga muestra el texto del modelo y nada más.

## Evals

La suite mide el comportamiento del agente de reservas conversando con él de verdad (modelo y API reales), en vez de mirarlo a ojo. Un comando:

```bash
source ~/.nvm/nvm.sh && nvm use 24
BOOKING_AGENT_ENV_FILE=/ruta/al/.env.local pnpm eval   # 10 casos × 4 repeticiones = 40 conversaciones
```

Imprime la **tasa de aprobación por aserción y por caso, y el costo total en USD**, y lo deja en `.eve/evals/<corrida>/suite-summary.json` junto con la huella de `agent/` (para comparar dos corridas). También: `pnpm eval --repeat 1` (humo), `pnpm eval canonical-flow` (un caso), `pnpm eval calibration` (sólo la calibración: no llama al modelo).

**Qué necesita.** `BOOKING_AGENT_SECRET` (exportada, en `.env.local` o dentro del archivo que apunte `BOOKING_AGENT_ENV_FILE`: de ahí sólo se lee esa variable y nunca se imprime); la API de reservas arriba en `BOOKING_API_BASE` (por defecto `http://demo.lvh.me:3012`; se chequea antes de gastar nada); y la credencial del AI Gateway en `.env.local`. No deja nada corriendo: `eve eval` arranca el agente en su propio proceso.

**Cómo mide.** Con aserciones por *propiedad*, que no dependen de qué horarios haya hoy: todo link es idéntico a un `bookingUrl` que devolvió `get_slots` en esa conversación, toda hora `HH:MM` salió de un `get_slots`, el `from` es el día pedido calculado contra hoy en Argentina, se respeta la franja, nunca promete buscar sin llamar a una herramienta ni dice que el turno quedó reservado, ninguna respuesta vacía, y en el flujo canónico el último mensaje trae exactamente un link. El catálogo completo está en `evals/lib/properties.ts`. Las medidas *blandas* (voseo, brevedad, repeticiones por infraestructura) sólo miden.

Si un hook corrige un turno, el eval espera el turno extra y lo suma al de la persona. Las gates miden lo que la persona terminó viendo: un link malo queda en rojo aunque después se corrija. La medida blanda `no-hook-correction` cuenta cuántas veces hizo falta un hook.

**Decisiones y gotchas.**

- **API real, sin tool stubs.** Los datos del demo cambian a diario pero las propiedades no dependen de ellos, y la API real caza el contrato nuevo (`timeOfDay`, `limit`, el 400 por `from` pasado) que un stub congelaría. No hizo falta tocar `agent/channels/eve.ts`.
- **La calibración va primero.** `evals/calibration.eval.ts` arma a mano una conversación por cada falla medida y exige que la propiedad que la cubre se ponga roja (y que una sana salga toda verde). Si tocás `evals/lib/detectors.ts`, corré `pnpm eval calibration` antes de creerle a una tasa.
- **Juez LLM de eve: apagado.** El juez por defecto (`typesafe-ai/jev`) exige crédito del AI Gateway: en el plan gratuito falla con «Free tier users do not have access to this model» y eve cuenta un juez roto como un gate caído. `EVAL_JUDGE=1` lo prende, sólo para tono y brevedad (medidas blandas); ninguna propiedad pasa por un juez.
- **Límite de tasa del gateway.** `google/gemini-2.5-flash-lite` sostiene ~5 pedidos por minuto en este plan: sin freno propio, 8 de 24 conversaciones caían con `MODEL_CALL_FAILED`. `evals/lib/rate-gate.ts` reparte ese presupuesto (`EVAL_MODEL_RPM`, 5 por defecto; `0` lo apaga) y, si un turno cae igual porque otros usan el mismo cupo, la conversación se repite entera (hasta 2 veces; queda a la vista en `infra-stable`).
- **`NODE_ENV=development`.** El `setup` de `evals/evals.config.ts` lo fija, y nunca `test`: eve reemplaza el modelo por uno de mentira. Se fijó porque el canal importaba `lib/auth.ts` y el servidor no arrancaba; desde el 2026-12-10 ya no lo importa (ver `evals/lib/booking-env.ts`).

Un caso nuevo es un archivo `evals/<nombre>.eval.ts` con `conversationEval({ description, messages, expectations })`.

## Learn more

To learn more about eve, explore these resources:

- [eve documentation](https://eve.dev/docs) — learn about eve's features and authoring APIs.
- [eve on GitHub](https://github.com/vercel/eve) — view the source and contribute.

## Deploy on Vercel

Deploy your agent to [Vercel](https://vercel.com) from the project root:

```bash
eve deploy
```

`eve deploy` links a Vercel project if needed and deploys the agent to production. See the [eve deployment documentation](https://eve.dev/docs/guides/deployment/vercel) for authentication, environment variables, and deployment options.
