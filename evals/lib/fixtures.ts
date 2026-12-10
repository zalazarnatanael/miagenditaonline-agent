/**
 * 🧪 Conversaciones armadas a mano para calibrar los detectores (`calibration.eval.ts`).
 *
 * Tienen la MISMA forma que lo que devuelve la API real (`catalog` y `slots`), pero con datos
 * chicos y fijos: la calibración no puede depender de qué horarios haya hoy ni de que el dev
 * server esté arriba.
 */
import type { Conversation, ToolCallRecord, TurnRecord } from "./conversation.js";

export const BASE_URL = "http://demo.lvh.me:3012";

export const CATALOG_OUTPUT = {
  business: { name: "Estudio Demo" },
  branches: [
    { slug: "belgrano", name: "Estudio Demo 📍 Belgrano", address: "Av. Cabildo 2300, Belgrano, CABA" },
    { slug: "palermo", name: "Estudio Demo 📍 Palermo", address: "Thames 1650, Palermo, CABA" },
  ],
  services: [
    { slug: "corte-de-pelo", name: "Corte de pelo", durationMins: 30, price: { amountArs: 10000, isFrom: true, label: "desde $10.000" }, branches: ["belgrano", "palermo"], hasGenderVariants: false },
    { slug: "corte-infantil", name: "Corte infantil", durationMins: 30, price: { amountArs: 9000, isFrom: false, label: "$9.000" }, branches: ["belgrano", "palermo"], hasGenderVariants: false },
    { slug: "corte-y-barba", name: "Corte + barba", durationMins: 45, price: { amountArs: 18000, isFrom: true, label: "desde $18.000" }, branches: ["belgrano", "palermo"], hasGenderVariants: false },
  ],
};

export interface FixtureProfessional {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly times: readonly string[];
}

export const CAMILA: FixtureProfessional = { id: "1dd9499d-302d-41c8-8eba-7a906325f567", slug: "camila-rossi", name: "Camila Rossi", times: ["14:45", "15:00", "17:00"] };
export const NICOLAS: FixtureProfessional = { id: "2a7ba0f3-b17a-44ee-bf68-4662c862693f", slug: "nicolas-ferreyra", name: "Nicolás Ferreyra", times: ["16:20", "16:30"] };

/**
 * El `bookingUrl` con el formato real: el profesional por su slug (en la URL no viaja ningún id) y
 * el `:` de la hora codificado (`%3A`).
 */
export function bookingUrl(professional: FixtureProfessional, date: string, time: string, branch: string): string {
  return `${BASE_URL}/reservar/confirmar?s=corte-de-pelo&e=${professional.slug}&d=${date}&t=${time.replace(":", "%3A")}&b=${branch}`;
}

export function slotsOutput(date: string, branch: string, professionals: readonly FixtureProfessional[]) {
  return {
    service: { slug: "corte-de-pelo", name: "Corte de pelo", durationMins: 30 },
    branch: { slug: branch, name: `Estudio Demo 📍 ${branch}` },
    lastBookableDate: "2027-02-09",
    days: [
      {
        date,
        professionals: professionals.map((professional) => ({
          id: professional.id,
          name: professional.name,
          times: professional.times.map((time) => ({ time, bookingUrl: bookingUrl(professional, date, time, branch) })),
        })),
      },
    ],
  };
}

export function call(name: string, input: Record<string, unknown>, output: unknown, status = "completed"): ToolCallRecord {
  return { name, input, output, status };
}

export function turn(user: string, reply: string, toolCalls: readonly ToolCallRecord[] = [], narration?: string): TurnRecord {
  return {
    user,
    texts: [...(narration ? [{ phase: "narration", text: narration }] : []), { phase: "reply", text: reply }],
    toolCalls,
  };
}

export function conversation(...turns: readonly TurnRecord[]): Conversation {
  return { turns };
}

/** Lo que devuelve `get_team` sin sucursal: el equipo del demo, con la forma real. */
export const TEAM_OUTPUT = {
  branches: [
    {
      slug: "belgrano",
      name: "Estudio Demo 📍 Belgrano",
      team: [
        { name: "Julieta Paz", headline: "Estilista · brushing y color", bio: null, specialties: ["Brushing", "Color"], yearsOfExperience: 8, instagram: "demo.julietap.miagendita", services: ["Brushing y peinado", "Corte de pelo"], workPhotos: 4 },
        { name: "Matías Quiroga", headline: "Barbero clásico", bio: null, specialties: ["Navaja"], yearsOfExperience: 15, instagram: null, services: ["Corte de pelo", "Corte + barba"], workPhotos: 3 },
      ],
    },
    {
      slug: "palermo",
      name: "Estudio Demo 📍 Palermo",
      team: [
        { name: "Camila Rossi", headline: "Colorista", bio: null, specialties: ["Rubios"], yearsOfExperience: 10, instagram: null, services: ["Color y mechas"], workPhotos: 3 },
        { name: "Nicolás Ferreyra", headline: "Barbero · fades y barba", bio: null, specialties: ["Fade", "Barba"], yearsOfExperience: 12, instagram: null, services: ["Corte de pelo", "Corte + barba"], workPhotos: 4 },
      ],
    },
  ],
};

/** Lo que devuelve `show_photos` con `professional: "Nicolás Ferreyra"`: la galería que dibuja el chat. */
export const NICOLAS_GALLERY = {
  title: "Trabajos de Nicolás Ferreyra",
  photos: [
    { url: "https://images.unsplash.com/photo-1599351431202-1e0f0137899a?w=1200&h=900&fit=crop", caption: "Fade con diseño a máquina", professional: "Nicolás Ferreyra", service: "Corte de pelo" },
    { url: "https://images.unsplash.com/photo-1532710093739-9470acff878f?w=1200&h=900&fit=crop", caption: "Barba con toalla caliente", professional: "Nicolás Ferreyra", service: "Perfilado de barba" },
  ],
};
