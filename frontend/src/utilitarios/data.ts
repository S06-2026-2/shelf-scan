// "2026-12-17" vira "17/12/2026". Lê o texto direto, para o fuso horário não mudar o dia.
export function dataCurta(data: string): string {
  const [ano, mes, dia] = data.split('-')
  return `${dia}/${mes}/${ano}`
}

// Data local daqui a N dias, no formato do banco (aaaa-mm-dd).
export function daquiA(dias: number): string {
  const data = new Date()
  data.setDate(data.getDate() + dias)
  const mes = String(data.getMonth() + 1).padStart(2, '0')
  const dia = String(data.getDate()).padStart(2, '0')
  return `${data.getFullYear()}-${mes}-${dia}`
}

function dias(quantidade: number): string {
  return `${quantidade} ${quantidade === 1 ? 'dia' : 'dias'}`
}

// "Vence em 3 dias", "Vence hoje", "Atrasado há 2 dias"
export function textoDoPrazo(diasParaVencimento: number): string {
  if (diasParaVencimento < 0) return `Atrasado há ${dias(-diasParaVencimento)}`
  if (diasParaVencimento === 0) return 'Vence hoje'
  return `Vence em ${dias(diasParaVencimento)}`
}
