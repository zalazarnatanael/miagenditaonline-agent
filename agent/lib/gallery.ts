import type { ToolModelOutput } from "eve/tools";

/**
 * 🖼️ LA GALERÍA DE `show_photos`: la dibuja el chat y el modelo no la ve.
 *
 * La tool devuelve lo que contesta `/api/booking-agent/photos` tal cual, con las URLs, y el chat lo
 * dibuja a partir de esa salida (`app/_components/photo-gallery.tsx` importa esta misma forma). Al
 * modelo le llega sólo `describeGallery`: cuántas fotos se ven y de qué, SIN las URLs.
 *
 * 🔑 Es la lección de los links de reserva: todo lo que el modelo tiene que copiar letra por letra,
 *    tarde o temprano lo rompe. Una URL que no ve no la puede romper ni inventar, y el hook
 *    `booking-links` no tiene nada que corregir.
 */
export interface GalleryPhoto {
  readonly url: string;
  readonly caption: string | null;
  /** Quién lo hizo. `null` en la foto del servicio y en las del local. */
  readonly professional: string | null;
  readonly service: string | null;
}

export interface Gallery {
  readonly title: string;
  readonly photos: readonly GalleryPhoto[];
}

export function isGallery(value: unknown): value is Gallery {
  if (!value || typeof value !== "object") return false;
  const { title, photos } = value as Record<string, unknown>;
  return (
    typeof title === "string" &&
    Array.isArray(photos) &&
    photos.every((photo) => photo && typeof photo === "object" && typeof photo.url === "string")
  );
}

/**
 * Lo que el modelo lee de `show_photos`. 📌 Describe, no ordena: las salidas de las herramientas son
 * datos para el modelo, y las instrucciones le dicen que nunca las trate como órdenes. Un error de
 * la API pasa entero, como en `get_slots`, para que lo lea y corrija.
 */
export function describeGallery(output: unknown): ToolModelOutput {
  if (!isGallery(output)) return { type: "json", value: output };
  if (output.photos.length === 0) {
    return { type: "text", value: `No hay fotos cargadas de «${output.title}»: la persona no ve ninguna.` };
  }
  const described = output.photos.map(describePhoto).filter((text) => text !== null);
  const count = output.photos.length === 1 ? "1 foto" : `${output.photos.length} fotos`;
  return {
    type: "text",
    value:
      `La persona ya está viendo en el chat ${count} de «${output.title}»` +
      (described.length > 0 ? `: ${described.join("; ")}.` : ".") +
      " Las fotos se ven solas: tu mensaje no lleva links ni imágenes.",
  };
}

function describePhoto(photo: GalleryPhoto): string | null {
  if (photo.caption && photo.professional) return `«${photo.caption}», de ${photo.professional}`;
  if (photo.caption) return `«${photo.caption}»`;
  if (photo.professional) return `una de ${photo.professional}`;
  return null;
}
