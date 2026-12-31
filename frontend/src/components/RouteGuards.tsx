import { Navigate, Outlet } from 'react-router-dom'
import { useReturnState } from '@/lib/loginRedirect'
import { useAuth } from '@/contexts/AuthContext'

export function ProtectedRoute() {
  const { isAuthenticated } = useAuth()
  const back = useReturnState()
  return isAuthenticated ? <Outlet /> : <Navigate to="/login" replace state={back} />
}

export function AdminRoute() {
  const { isAuthenticated, user } = useAuth()
  const back = useReturnState()
  if (!isAuthenticated) return <Navigate to="/login" replace state={back} />
  if (!user?.is_staff) return <Navigate to="/" replace />
  return <Outlet />
}
