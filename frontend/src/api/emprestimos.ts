import type { Emprestimo } from '../tipos/emprestimo'
import { chamar, comJson, rotaDoUsuario } from './banco'

// GET /usuario/{id}/emprestimo (EmprestimoDoUsuario): empréstimos ativos dos dois lados, o mais urgente primeiro
interface EmprestimoDoContrato {
  papel: 'dono' | 'mutuario'
  livroId: number
  titulo: string
  dono: { id: number; nome: string }
  mutuario: { id: number; nome: string }
  dataEmprestimo: string
  dataPrevistaDevolucao: string | null
  diasParaVencimento: number | null
  vencendo: boolean
  vencido: boolean
}

function converter(emprestimo: EmprestimoDoContrato): Emprestimo {
  return {
    livroId: String(emprestimo.livroId),
    titulo: emprestimo.titulo,
    papel: emprestimo.papel,
    outraPessoa: emprestimo.papel === 'dono' ? emprestimo.mutuario.nome : emprestimo.dono.nome,
    desde: emprestimo.dataEmprestimo,
    devolverAte: emprestimo.dataPrevistaDevolucao ?? undefined,
    diasParaVencimento: emprestimo.diasParaVencimento ?? undefined,
    vencendo: emprestimo.vencendo,
    vencido: emprestimo.vencido,
  }
}

export async function listarEmprestimos(usuarioId: string): Promise<Emprestimo[]> {
  const resposta = await chamar(`${rotaDoUsuario(usuarioId)}/emprestimo`)
  const lista: EmprestimoDoContrato[] = await resposta.json()
  return lista.map(converter)
}

function rotaDoEmprestimo(donoId: string, livroId: string): string {
  return `${rotaDoUsuario(donoId)}/livro/${encodeURIComponent(livroId)}/emprestimo`
}

// dataPrevista no formato aaaa-mm-dd. O banco só empresta para amigos e exige uma data depois de hoje.
export async function emprestarLivro(
  donoId: string,
  livroId: string,
  amigoId: string,
  dataPrevista: string,
): Promise<void> {
  await chamar(
    rotaDoEmprestimo(donoId, livroId),
    comJson('POST', { mutuarioId: Number(amigoId), dataPrevistaDevolucao: dataPrevista }),
  )
}

// Sem data no corpo, o banco registra a devolução com a data de hoje
export async function devolverLivro(donoId: string, livroId: string): Promise<void> {
  await chamar(`${rotaDoEmprestimo(donoId, livroId)}/devolucao`, comJson('POST', {}))
}
