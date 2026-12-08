// "Ana Clara Souza" vira "AS"; um nome só vira as duas primeiras letras.
export function iniciaisDe(nome: string): string {
  const partes = nome
    .trim()
    .split(/\s+/)
    .filter((parte) => parte !== '')
  if (partes.length === 0) return '?'
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase()
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase()
}

// A mesma cor de avatar (1 a 6) para a mesma pessoa, como corDoTitulo faz com as capas.
export function corDaPessoa(id: string): number {
  const soma = [...id].reduce((total, letra) => total + letra.charCodeAt(0), 0)
  return (soma % 6) + 1
}
