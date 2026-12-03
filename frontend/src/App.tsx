import { Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { AdicionarLivro } from './pages/AdicionarLivro'
import { ConfirmarLivro } from './pages/ConfirmarLivro'
import { Emprestimos } from './pages/Emprestimos'
import { Estante } from './pages/Estante'
import { Inicio } from './pages/Inicio'
import { Perfil } from './pages/Perfil'

function App() {
  return (
    <Routes>
      {/* A página inicial fica fora do layout com menu lateral */}
      <Route index element={<Inicio />} />
      <Route element={<Layout />}>
        <Route path="perfil" element={<Perfil />} />
        <Route path="estante" element={<Estante />} />
        <Route path="estante/adicionar" element={<AdicionarLivro />} />
        <Route path="estante/adicionar/confirmar" element={<ConfirmarLivro />} />
        <Route path="emprestimos" element={<Emprestimos />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

export default App
