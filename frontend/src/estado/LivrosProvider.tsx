import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { enriquecerLivro, listarLivros, modoDemonstracao, salvarLivro } from '../api/livros'
import { avisarLivroSalvo } from '../api/telegram'
import { livros as livrosDeExemplo } from '../mocks/livros'
import { usuarioAtual } from '../mocks/usuario'
import type { Livro, NovoLivro } from '../tipos/livro'
import { livroLocal } from '../utilitarios/livro'
import { LivrosContext } from './LivrosContext'

type Resultado = { livros: Livro[] } | { erro: string }

// Busca a estante no banco. Nunca lança: a falha volta como mensagem para a tela mostrar.
async function buscar(): Promise<Resultado> {
  try {
    return { livros: await listarLivros(usuarioAtual.id) }
  } catch (falha) {
    return { erro: falha instanceof Error ? falha.message : 'Não foi possível carregar a estante.' }
  }
}

function listaDeCampos(campos: string[]): string {
  if (campos.length <= 1) return campos.join('')
  return `${campos.slice(0, -1).join(', ')} e ${campos[campos.length - 1]}`
}

// Com o banco configurado (modo real), a estante vem do database-service. Sem ele, fica em memória:
// recarregar a página volta ao exemplo.
export function LivrosProvider({ children }: { children: ReactNode }) {
  const [livros, setLivros] = useState<Livro[]>(modoDemonstracao ? livrosDeExemplo : [])
  const [carregando, setCarregando] = useState(!modoDemonstracao)
  const [erro, setErro] = useState<string | null>(null)
  const [enriquecendo, setEnriquecendo] = useState<ReadonlySet<string>>(new Set())
  const [aviso, setAviso] = useState<string | null>(null)

  const aplicar = useCallback((resultado: Resultado) => {
    if ('livros' in resultado) {
      setLivros(resultado.livros)
      setErro(null)
    } else {
      setErro(resultado.erro)
    }
    setCarregando(false)
  }, [])

  useEffect(() => {
    if (!modoDemonstracao) void buscar().then(aplicar)
  }, [aplicar])

  const recarregar = useCallback(() => {
    setCarregando(true)
    void buscar().then(aplicar)
  }, [aplicar])

  const sincronizar = useCallback(async () => {
    if (!modoDemonstracao) aplicar(await buscar())
  }, [aplicar])

  // Roda em segundo plano depois de salvar (e pelo botão dos detalhes): o livro já está no banco, então uma
  // falha da IA só vira aviso. Devolve a mesma mensagem do aviso, para o painel de detalhes mostrar.
  const completarComIa = useCallback(
    async (livroId: string, textoBruto?: string, depoisDeSalvar = true): Promise<string> => {
      setEnriquecendo((atuais) => new Set(atuais).add(livroId))
      let mensagem: string
      try {
        const resumo = await enriquecerLivro(usuarioAtual.id, livroId, textoBruto)
        aplicar(await buscar())
        mensagem =
          resumo.campos.length > 0
            ? `A IA completou: ${listaDeCampos(resumo.campos)}. ${resumo.aviso}`
            : 'A IA não encontrou dados novos para esse livro.'
      } catch {
        mensagem = depoisDeSalvar
          ? 'O livro foi salvo, mas a IA não conseguiu completá-lo agora.'
          : 'A IA não conseguiu completar o livro agora. Tente de novo em instantes.'
      } finally {
        setEnriquecendo((atuais) => {
          const restantes = new Set(atuais)
          restantes.delete(livroId)
          return restantes
        })
      }
      setAviso(mensagem)
      return mensagem
    },
    [aplicar],
  )

  const enriquecer = useCallback(
    (livroId: string) => completarComIa(livroId, undefined, false),
    [completarComIa],
  )

  const adicionarLivro = useCallback(
    async (novo: NovoLivro) => {
      if (modoDemonstracao) {
        setLivros((atuais) => [livroLocal(novo), ...atuais])
        return
      }
      const livroId = await salvarLivro(usuarioAtual.id, novo)
      // O aviso no Telegram é um extra: se o serviço de notificações estiver fora, o livro continua salvo.
      avisarLivroSalvo(usuarioAtual.id, novo.titulo, novo.autores).catch(() => undefined)
      aplicar(await buscar())
      void completarComIa(livroId, novo.textoBruto)
    },
    [aplicar, completarComIa],
  )

  const fecharAviso = useCallback(() => setAviso(null), [])

  const valor = useMemo(
    () => ({
      livros,
      carregando,
      erro,
      recarregar,
      sincronizar,
      adicionarLivro,
      enriquecendo,
      enriquecer,
      aviso,
      fecharAviso,
    }),
    [livros, carregando, erro, recarregar, sincronizar, adicionarLivro, enriquecendo, enriquecer, aviso, fecharAviso],
  )

  return <LivrosContext.Provider value={valor}>{children}</LivrosContext.Provider>
}
