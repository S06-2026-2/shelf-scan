import { createContext, useContext } from 'react'
import type { Livro, NovoLivro } from '../tipos/livro'

export interface LivrosContextoValor {
  livros: Livro[]
  carregando: boolean
  erro: string | null
  recarregar: () => void
  // depois de editar, excluir, emprestar ou devolver: busca a estante de novo, sem mostrar "Carregando…"
  sincronizar: () => Promise<void>
  adicionarLivro: (livro: NovoLivro) => Promise<void>
  // ids dos livros que a IA está completando agora
  enriquecendo: ReadonlySet<string>
  // roda o agente enriquecedor de novo num livro já salvo; devolve a mensagem do resultado
  enriquecer: (livroId: string) => Promise<string>
  // faixa de aviso da estante (resultado do enriquecimento), até a pessoa fechar
  aviso: string | null
  fecharAviso: () => void
}

export const LivrosContext = createContext<LivrosContextoValor | null>(null)

export function useLivros(): LivrosContextoValor {
  const contexto = useContext(LivrosContext)
  if (!contexto) {
    throw new Error('useLivros precisa estar dentro de um LivrosProvider')
  }
  return contexto
}
