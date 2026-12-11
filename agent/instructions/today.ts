import { defineDynamic, defineInstructions } from "eve/instructions";

/**
 * 📅 QUÉ DÍA ES HOY, en Argentina, antes de cada llamada al modelo.
 *
 * El modelo no sabe la fecha, y sin ella traduce mal «el jueves» o pide «la fecha exacta». Tampoco
 * se le puede dejar el cálculo del día de la semana: lo hace mal. Por eso va la lista de los
 * próximos días ya resuelta, con la fecha que espera `from` en `get_slots`.
 *
 * 🔑 TIENE QUE SER `defineDynamic`. Un `defineInstructions` suelto corre una sola vez, al
 *    compilar, y la fecha quedaría clavada en el día del deploy.
 *
 * 📌 SÓLO EL DÍA, NO LA HORA. El texto cambia una vez por día y no rompe la caché del prompt en
 *    cada mensaje. Si un horario de hoy ya pasó, lo dice `get_slots`, que no lo devuelve.
 */
const TIME_ZONE = "America/Argentina/Buenos_Aires";

const isoInArgentina = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const longDay = new Intl.DateTimeFormat("es-AR", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const weekdayOf = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", weekday: "long" });

/** El día `offset` contado desde `today` (`AAAA-MM-DD`), al mediodía UTC para que ningún huso lo corra. */
function dayFrom(today: string, offset: number): Date {
  const [year, month, day] = today.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + offset, 12));
}

export default defineDynamic(() => {
  const today = isoInArgentina.format(new Date());
  const nextDays = Array.from({ length: 7 }, (_, index) => {
    const day = dayFrom(today, index + 1);
    const iso = day.toISOString().slice(0, 10);
    const [, month, dayOfMonth] = iso.split("-");
    // «jueves 10/12» a mano: el formato corto de es-AR escribe «10-12», y las instrucciones dicen «10/12».
    return `- ${index === 0 ? "mañana, " : ""}${weekdayOf.format(day)} ${dayOfMonth}/${month} → ${iso}`;
  });

  return defineInstructions({
    content: [
      "# Hoy",
      "",
      `Hoy es ${longDay.format(dayFrom(today, 0)).replace(",", "")} (${today}), en Argentina.`,
      "",
      "Los próximos días, con la fecha que va en `from` de `get_slots`:",
      ...nextDays,
    ].join("\n"),
  });
});
