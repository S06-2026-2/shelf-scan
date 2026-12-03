export interface Emprestimo {
  livroId: string
  titulo: string
  // dono: eu emprestei; mutuario: eu peguei emprestado
  papel: 'dono' | 'mutuario'
  outraPessoa: string
  // datas no formato aaaa-mm-dd
  desde: string
  devolverAte?: string
  // negativo quando atrasado
  diasParaVencimento?: number
  vencendo: boolean
  vencido: boolean
}
