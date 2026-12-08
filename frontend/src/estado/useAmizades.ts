import { useCallback, useEffect, useState } from 'react'
import { modoDemonstracao } from '../api/banco'
import {
  aceitarPedido,
  listarAmigos,
  listarPedidosEnviados,
  listarPedidosRecebidos,
  listarUsuarios,
  pedirAmizade,
  recusarPedido,
} from '../api/social'
import { amigosIniciais, pedidosIniciais } from '../mocks/social'
import { usuarioAtual } from '../mocks/usuario'
import type { Pessoa } from '../tipos/social'

interface Amizades {
  amigos: Pessoa[]
  recebidos: Pessoa[]
  enviados: Pessoa[]
  // quem ainda pode receber um pedido: nem eu, nem amigo, nem quem tem pedido pendente
  sugestoes: Pessoa[]
}

const VAZIO: Amizades = { amigos: [], recebidos: [], enviados: [], sugestoes: [] }
const EXEMPLO: Amizades = { amigos: amigosIniciais, recebidos: pedidosIniciais, enviados: [], sugestoes: [] }

async function buscarAmizades(): Promise<Amizades> {
  const id = usuarioAtual.id
  const [amigos, recebidos, enviados, usuarios] = await Promise.all([
    listarAmigos(id),
    listarPedidosRecebidos(id),
    listarPedidosEnviados(id),
    listarUsuarios(),
  ])
  const ocupados = new Set([id, ...[...amigos, ...recebidos, ...enviados].map((pessoa) => pessoa.id)])
  return { amigos, recebidos, enviados, sugestoes: usuarios.filter((pessoa) => !ocupados.has(pessoa.id)) }
}

type Resultado = { dados: Amizades } | { erro: string }

// Nunca lança: a falha volta como mensagem para o Perfil mostrar.
async function buscar(): Promise<Resultado> {
  try {
    return { dados: await buscarAmizades() }
  } catch (falha) {
    return { erro: falha instanceof Error ? falha.message : 'Não foi possível carregar os amigos.' }
  }
}

// Amigos e pedidos do Perfil. Com o banco, tudo vem dele; no modo demonstração, os exemplos mudam só em memória.
export function useAmizades() {
  const [dados, setDados] = useState<Amizades>(modoDemonstracao ? EXEMPLO : VAZIO)
  const [erro, setErro] = useState<string | null>(null)

  const aplicar = useCallback((resultado: Resultado) => {
    if ('dados' in resultado) {
      setDados(resultado.dados)
      setErro(null)
    } else {
      setErro(resultado.erro)
    }
  }, [])

  useEffect(() => {
    if (!modoDemonstracao) void buscar().then(aplicar)
  }, [aplicar])

  // Cada ação chama o banco e recarrega tudo: um pedido aceito vira amigo, e um pedido cruzado vira amizade na hora
  const agir = useCallback(
    async (acao: () => Promise<void>) => {
      try {
        await acao()
      } catch (falha) {
        setErro(falha instanceof Error ? falha.message : 'Algo deu errado.')
        return
      }
      aplicar(await buscar())
    },
    [aplicar],
  )

  const aceitar = useCallback(
    (pessoa: Pessoa) => {
      if (modoDemonstracao) {
        setDados((atual) => ({
          ...atual,
          recebidos: atual.recebidos.filter((pedido) => pedido.id !== pessoa.id),
          amigos: [pessoa, ...atual.amigos],
        }))
        return
      }
      void agir(() => aceitarPedido(usuarioAtual.id, pessoa.id))
    },
    [agir],
  )

  const recusar = useCallback(
    (pessoa: Pessoa) => {
      if (modoDemonstracao) {
        setDados((atual) => ({ ...atual, recebidos: atual.recebidos.filter((pedido) => pedido.id !== pessoa.id) }))
        return
      }
      void agir(() => recusarPedido(usuarioAtual.id, pessoa.id))
    },
    [agir],
  )

  const pedir = useCallback(
    (pessoa: Pessoa) => {
      void agir(() => pedirAmizade(usuarioAtual.id, pessoa.id))
    },
    [agir],
  )

  return { ...dados, erro, aceitar, recusar, pedir }
}
