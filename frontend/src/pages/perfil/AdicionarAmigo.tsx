import { useState, type FormEvent } from 'react'
import { AvatarPessoa } from '../../components/AvatarPessoa'
import type { Pessoa } from '../../tipos/social'

interface Propriedades {
  sugestoes: Pessoa[]
  enviados: Pessoa[]
  aoPedir: (pessoa: Pessoa) => void
}

// O banco ainda não busca por nome: a lista traz todos os usuários que ainda não são amigos nem têm pedido aberto.
export function AdicionarAmigo({ sugestoes, enviados, aoPedir }: Propriedades) {
  const [escolhido, setEscolhido] = useState('')
  const pessoa = sugestoes.find((sugestao) => sugestao.id === escolhido)

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    if (!pessoa) return
    aoPedir(pessoa)
    setEscolhido('')
  }

  return (
    <section aria-labelledby="titulo-adicionar-amigo" className="perfil-secao">
      <h2 id="titulo-adicionar-amigo">Adicionar amigo</h2>

      {sugestoes.length === 0 ? (
        <p className="perfil-vazio">Não há mais ninguém para convidar por enquanto.</p>
      ) : (
        <form className="perfil-adicionar" onSubmit={enviar}>
          <select
            aria-label="Pessoa para adicionar"
            value={escolhido}
            onChange={(evento) => setEscolhido(evento.target.value)}
          >
            <option value="">Escolha uma pessoa…</option>
            {sugestoes.map((sugestao) => (
              <option key={sugestao.id} value={sugestao.id}>
                {sugestao.nome}
              </option>
            ))}
          </select>
          <button type="submit" className="botao botao-primario botao-pequeno" disabled={!pessoa}>
            Enviar pedido
          </button>
        </form>
      )}

      {enviados.length > 0 && (
        <ul aria-label="Pedidos enviados">
          {enviados.map((enviado) => (
            <li key={enviado.id} className="perfil-pedido">
              <AvatarPessoa iniciais={enviado.iniciais} cor={enviado.cor} tamanho={36} />
              <div className="perfil-pedido-texto">
                <strong>{enviado.nome}</strong>
                <span>Pedido enviado, esperando resposta</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
