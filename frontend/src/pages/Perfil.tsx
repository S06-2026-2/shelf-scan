import { useState } from 'react'
import { modoDemonstracao } from '../api/banco'
import { CartaoTelegram } from '../components/CartaoTelegram'
import { useLivros } from '../estado/LivrosContext'
import { useAmizades } from '../estado/useAmizades'
import { bibliotecasIniciais } from '../mocks/social'
import { usuarioAtual } from '../mocks/usuario'
import { AdicionarAmigo } from './perfil/AdicionarAmigo'
import { Amigos } from './perfil/Amigos'
import { Bibliotecas } from './perfil/Bibliotecas'
import { Recomendacoes } from './perfil/Recomendacoes'
import { SolicitacoesAmizade } from './perfil/SolicitacoesAmizade'
import './Perfil.css'

export function Perfil() {
  const { livros } = useLivros()
  // Amigos e pedidos vêm do banco (no modo demonstração, dos exemplos); bibliotecas continuam de exemplo
  const { amigos, recebidos, enviados, sugestoes, erro: erroDasAmizades, aceitar, recusar, pedir } = useAmizades()
  const [bibliotecas, setBibliotecas] = useState(bibliotecasIniciais)

  function entrarNaBiblioteca(id: string) {
    setBibliotecas((atuais) =>
      atuais.map((biblioteca) => (biblioteca.id === id ? { ...biblioteca, membro: true } : biblioteca)),
    )
  }

  const totalBibliotecas = bibliotecas.filter((biblioteca) => biblioteca.membro).length

  return (
    <div className="perfil">
      <header className="perfil-cabecalho">
        <span className="avatar avatar-grande" aria-hidden="true">
          {usuarioAtual.iniciais}
        </span>
        <div>
          <h1>{usuarioAtual.nome}</h1>
          <p className="perfil-arroba">{usuarioAtual.arroba}</p>
          <dl className="perfil-numeros">
            <div>
              <dt>livros na estante</dt>
              <dd>{livros.length}</dd>
            </div>
            <div>
              <dt>amigos</dt>
              <dd>{amigos.length}</dd>
            </div>
            <div>
              <dt>bibliotecas</dt>
              <dd>{totalBibliotecas}</dd>
            </div>
          </dl>
        </div>
      </header>

      <CartaoTelegram usuarioId={usuarioAtual.id} />

      {erroDasAmizades && (
        <p className="perfil-erro" role="alert">
          {erroDasAmizades}
        </p>
      )}
      <SolicitacoesAmizade pedidos={recebidos} aoAceitar={aceitar} aoRecusar={recusar} />
      <Amigos amigos={amigos} />
      {!modoDemonstracao && <AdicionarAmigo sugestoes={sugestoes} enviados={enviados} aoPedir={pedir} />}
      <Bibliotecas bibliotecas={bibliotecas} aoEntrar={entrarNaBiblioteca} />
      <Recomendacoes />
    </div>
  )
}
