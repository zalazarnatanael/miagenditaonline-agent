/** Minúsculas y sin tildes: «quedó» y «QUEDO» son la misma palabra para una regex. */
export function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}
