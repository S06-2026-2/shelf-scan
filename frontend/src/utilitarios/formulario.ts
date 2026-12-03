export function opcional(texto: string): string | undefined {
  const limpo = texto.trim()
  return limpo === '' ? undefined : limpo
}

// Campos <input type="number"> devolvem "" quando vazios ou inválidos.
export function numeroOpcional(texto: string): number | undefined {
  return texto.trim() === '' ? undefined : Number(texto)
}

// "Machado de Assis, Fulano" vira ["Machado de Assis", "Fulano"] (serve para autores e gêneros).
export function separarLista(texto: string): string[] {
  return texto
    .split(/[,;]/)
    .map((item) => item.trim())
    .filter((item) => item !== '')
}
