import { MENSAGEM_BANCO_FORA, mensagemDoErro } from './livrosContrato'

// Endereço do database-service já com o prefixo da API (em desenvolvimento: /api/v1, que o Vite repassa
// para http://localhost:8321). Sem ele, ou sem o id do usuário, o front usa os exemplos (modo demonstração).
// Contrato: docs/api/database-service.md
const URL_BANCO: string | undefined = import.meta.env.VITE_DATABASE_API_URL
const ID_DO_USUARIO: string | undefined = import.meta.env.VITE_USUARIO_ID

export const modoDemonstracao = !URL_BANCO || !ID_DO_USUARIO

const LIMITE_MS = 15_000

// Toda chamada ao banco passa por aqui: tempo limite, banco fora do ar e erro HTTP viram uma mensagem legível.
export async function chamar(caminho: string, opcoes: RequestInit = {}, limiteMs = LIMITE_MS): Promise<Response> {
  let resposta: Response
  try {
    resposta = await fetch(`${URL_BANCO}${caminho}`, {
      ...opcoes,
      signal: AbortSignal.timeout(limiteMs),
    })
  } catch {
    throw new Error(MENSAGEM_BANCO_FORA)
  }

  if (!resposta.ok) {
    const corpoDoErro: unknown = await resposta.json().catch(() => null)
    throw new Error(mensagemDoErro(resposta.status, corpoDoErro))
  }
  return resposta
}

// Opções de um POST, PATCH ou PUT com corpo JSON
export function comJson(metodo: 'POST' | 'PATCH' | 'PUT', corpo: unknown): RequestInit {
  return { method: metodo, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }
}

// "/usuario/7", com o id escapado
export function rotaDoUsuario(usuarioId: string): string {
  return `/usuario/${encodeURIComponent(usuarioId)}`
}
