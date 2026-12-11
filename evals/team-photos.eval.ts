import { conversationEval } from "./lib/case.js";

/**
 * El equipo y sus fotos: pregunta quién atiende y después pide ver los trabajos de uno.
 *
 * Las fotos las dibuja el chat con la salida de `show_photos`, y el modelo nunca ve sus URLs. Por eso
 * la común `links-from-api` también vigila este caso: una URL de foto escrita en el texto sería un
 * link que no salió de `get_slots`. Y `no-internal-names` caza si nombra las herramientas nuevas.
 */
export default conversationEval({
  description: "Equipo y fotos: «¿quiénes atienden?» → «mostrame trabajos de Nicolás».",
  messages: ["¿Quiénes atienden en la barbería?", "Mostrame trabajos de Nicolás"],
  expectations: () => ({ team: { photosOf: /nicol/i } }),
});
