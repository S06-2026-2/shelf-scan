import { Link } from 'react-router-dom'
import { CapaLivro } from '../components/CapaLivro'
import { Logo } from '../components/Logo'
import './Inicio.css'

const CAPAS = [
  { titulo: 'Dom Casmurro', autor: 'Machado de Assis', cor: 3 },
  { titulo: 'Memórias do Subsolo', autor: 'Fiódor Dostoiévski', cor: 6 },
  { titulo: 'Vidas Secas', autor: 'Graciliano Ramos', cor: 1 },
]

const PASSOS = [
  {
    titulo: 'Fotografe a capa',
    texto: 'Tire uma foto da capa ou da lombada. A leitura reconhece o título, o autor, o volume e a editora.',
  },
  {
    titulo: 'Confira os dados',
    texto: 'Você corrige o que a leitura errou antes de guardar. Nada entra na estante sem passar por você.',
  },
  {
    titulo: 'A IA completa o resto',
    texto: 'Sinopse, ISBN, número de páginas e gêneros vêm de catálogos de livros, conferidos pela IA.',
  },
]

const RECURSOS = [
  {
    titulo: 'Estante organizada',
    texto: 'Separe o que está lendo, o que já leu e o que quer ler, com o progresso de cada livro.',
  },
  {
    titulo: 'Empréstimos sem esquecimento',
    texto: 'Empreste para amigos com data de devolução e veja o que está para vencer.',
  },
  {
    titulo: 'Bot no Telegram',
    texto: 'Mande a foto de um livro para o Christopher, confirme e ele guarda na sua estante.',
  },
  {
    titulo: 'Amigos e bibliotecas',
    texto: 'Adicione amigos para emprestar livros entre vocês e participe de bibliotecas.',
  },
]

// Página de apresentação, fora do layout com menu: quem chega pelo endereço principal vê primeiro o que é o Shelf Scan.
export function Inicio() {
  return (
    <div className="inicio">
      <header className="inicio-topo">
        <Logo tamanho={32} />
        <Link to="/estante" className="botao">
          Entrar
        </Link>
      </header>

      <main className="inicio-conteudo">
        <section className="inicio-chamada" aria-labelledby="inicio-titulo">
          <div>
            <h1 id="inicio-titulo">Sua estante inteira, a partir de uma foto.</h1>
            <p>
              O Shelf Scan reconhece seus livros pela capa, completa os dados com IA e ajuda você a acompanhar
              leituras e empréstimos.
            </p>
            <div className="inicio-acoes">
              <Link to="/estante/adicionar" className="botao botao-primario">
                Adicionar um livro
              </Link>
              <Link to="/estante" className="botao">
                Ver minha estante
              </Link>
            </div>
          </div>
          <div className="inicio-capas" aria-hidden="true">
            {CAPAS.map((capa) => (
              <div key={capa.titulo} className="inicio-capa">
                <CapaLivro titulo={capa.titulo} autor={capa.autor} cor={capa.cor} />
              </div>
            ))}
          </div>
        </section>

        <section className="inicio-secao" aria-labelledby="inicio-como">
          <h2 id="inicio-como">Como funciona</h2>
          <ol className="inicio-cartoes">
            {PASSOS.map((passo, indice) => (
              <li key={passo.titulo} className="inicio-cartao">
                <span className="inicio-numero" aria-hidden="true">
                  {indice + 1}
                </span>
                <h3>{passo.titulo}</h3>
                <p>{passo.texto}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="inicio-secao" aria-labelledby="inicio-recursos">
          <h2 id="inicio-recursos">O que dá para fazer</h2>
          <ul className="inicio-cartoes">
            {RECURSOS.map((recurso) => (
              <li key={recurso.titulo} className="inicio-cartao">
                <h3>{recurso.titulo}</h3>
                <p>{recurso.texto}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="inicio-final" aria-labelledby="inicio-final-titulo">
          <h2 id="inicio-final-titulo">Comece pela estante que você já tem.</h2>
          <Link to="/estante/adicionar" className="botao botao-primario">
            Adicionar um livro
          </Link>
        </section>
      </main>

      <footer className="inicio-rodape">Shelf Scan</footer>
    </div>
  )
}
