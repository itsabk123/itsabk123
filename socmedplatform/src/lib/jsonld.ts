/**
 * Serialises structured data for a <script type="application/ld+json"> block.
 * Plain JSON.stringify is NOT safe here: a value containing "</script>" would close the block and let attacker-controlled
 * text run as HTML/JS. Escaping "<" (and the two JS line separators) makes the output inert in every HTML context.
 */
export const jsonLd = (data: unknown) =>
  JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
