import { Suspense } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { lazyPage } from '@/lib/lazyPage'
import PageSpinner from '@/components/PageSpinner'
import { AuthProvider } from '@/contexts/AuthContext'
import { ThemeProvider } from '@/contexts/ThemeContext'
import { AccentThemeProvider } from '@/contexts/AccentThemeContext'
import { LanguageProvider } from '@/contexts/LanguageContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { QueryClientProvider } from '@tanstack/react-query'
import { appQueryClient } from '@/lib/queryClient'
import { ProtectedRoute, AdminRoute } from '@/components/RouteGuards'
import PublicLayout from '@/layouts/PublicLayout'
import BeautyLayout from '@/layouts/BeautyLayout'
import InstallPrompt from '@/components/InstallPrompt'
import AppStatus from '@/components/AppStatus'
import RouteMeta from '@/components/RouteMeta'

import HomePage from '@/pages/public/HomePage'
import { NotFoundPage, PrivacyPage, TermsPage } from '@/pages/public/InfoPages'
import PageTracker from '@/components/PageTracker'

// Customer pages (except Home) load on demand, so the first visit stays small.
const LoginPage = lazyPage(() => import('@/pages/auth/LoginPage'))
const SignupPage = lazyPage(() => import('@/pages/auth/SignupPage'))
const ChangePasswordPage = lazyPage(() => import('@/pages/auth/ChangePasswordPage'))
const ForgotPasswordPage = lazyPage(() => import('@/pages/auth/ForgotPasswordPage'))
const ResetPasswordPage = lazyPage(() => import('@/pages/auth/ResetPasswordPage'))
const ProductsPage = lazyPage(() => import('@/pages/public/ProductsPage'))
const ProductDetailPage = lazyPage(() => import('@/pages/public/ProductDetailPage'))
const HandbagsPage = lazyPage(() => import('@/pages/public/HandbagsPage'))
const HandbagDetailPage = lazyPage(() => import('@/pages/public/HandbagDetailPage'))
const ClothesPage = lazyPage(() => import('@/pages/public/ClothesPage'))
const ClothesDetailPage = lazyPage(() => import('@/pages/public/ClothesDetailPage'))
const ServicesPage = lazyPage(() => import('@/pages/public/ServicesPage'))
const GalleryPage = lazyPage(() => import('@/pages/public/GalleryPage'))
const OffersPage = lazyPage(() => import('@/pages/public/OffersPage'))
const AboutPage = lazyPage(() => import('@/pages/public/AboutPage'))
const WishlistPage = lazyPage(() => import('@/pages/public/WishlistPage'))
const OrdersPage = lazyPage(() => import('@/pages/public/OrdersPage'))
const ReservationPage = lazyPage(() => import('@/pages/public/ReservationPage'))
const ProfilePage = lazyPage(() => import('@/pages/public/ProfilePage'))
const BeautyPage = lazyPage(() => import('@/pages/public/BeautyPage'))
const BeautyServicesPage = lazyPage(() => import('@/pages/public/BeautyServicesPage'))
const FashionPage = lazyPage(() => import('@/pages/public/FashionPage'))

// Admin pages load on demand so customers never download them.
const AdminLayout = lazyPage(() => import('@/layouts/AdminLayout'))
const AdminDashboardPage = lazyPage(() => import('@/pages/admin/AdminDashboardPage'))
const AdminProductsPage = lazyPage(() => import('@/pages/admin/AdminProductsPage'))
const AdminHandbagsPage = lazyPage(() => import('@/pages/admin/AdminHandbagsPage'))
const AdminClothesPage = lazyPage(() => import('@/pages/admin/AdminClothesPage'))
const AdminInventoryPage = lazyPage(() => import('@/pages/admin/AdminInventoryPage'))
const AdminExpensesPage = lazyPage(() => import('@/pages/admin/AdminExpensesPage'))
const AdminEmployeesPage = lazyPage(() => import('@/pages/admin/AdminEmployeesPage'))
const AdminCustomersPage = lazyPage(() => import('@/pages/admin/AdminCustomersPage'))
const AdminCustomerProfilePage = lazyPage(() => import('@/pages/admin/AdminCustomerProfilePage'))
const AdminServicesPage = lazyPage(() => import('@/pages/admin/AdminServicesPage'))
const AdminGalleryPage = lazyPage(() => import('@/pages/admin/AdminGalleryPage'))
const AdminOffersPage = lazyPage(() => import('@/pages/admin/AdminOffersPage'))
const AdminBannersPage = lazyPage(() => import('@/pages/admin/AdminBannersPage'))
const AdminUsersPage = lazyPage(() => import('@/pages/admin/AdminUsersPage'))
const AdminInvoicesPage = lazyPage(() => import('@/pages/admin/AdminInvoicesPage'))
const AdminReservationsPage = lazyPage(() => import('@/pages/admin/AdminReservationsPage'))
const AdminOrdersPage = lazyPage(() => import('@/pages/admin/AdminOrdersPage'))
const AdminSlotConfigPage = lazyPage(() => import('@/pages/admin/AdminSlotConfigPage'))
const AdminStagingPage = lazyPage(() => import('@/pages/admin/AdminStagingPage'))
const AdminExecutiveDashboardPage = lazyPage(() => import('@/pages/admin/AdminExecutiveDashboardPage'))
const AdminActivityLogsPage = lazyPage(() => import('@/pages/admin/AdminActivityLogsPage'))
const AdminReviewsPage = lazyPage(() => import('@/pages/admin/AdminReviewsPage'))
const AdminShopAnalyticsPage = lazyPage(() => import('@/pages/admin/AdminShopAnalyticsPage'))
const AdminServiceSalesPage = lazyPage(() => import('@/pages/admin/AdminServiceSalesPage'))
const AdminClothesCategoriesPage = lazyPage(() => import('@/pages/admin/AdminClothesCategoriesPage'))

export default function App() {
  return (
    <QueryClientProvider client={appQueryClient}>
    <LanguageProvider>
    <ThemeProvider>
    <AccentThemeProvider>
    <ToastProvider>
    <AuthProvider>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/products" element={<ProductsPage />} />
          <Route path="/products/:id" element={<ProductDetailPage />} />
          <Route path="/handbags" element={<HandbagsPage />} />
          <Route path="/handbags/:id" element={<HandbagDetailPage />} />
          <Route path="/clothes" element={<ClothesPage />} />
          <Route path="/clothes/:id" element={<ClothesDetailPage />} />
          <Route path="/services" element={<ServicesPage />} />
          <Route path="/gallery" element={<GalleryPage />} />
          <Route path="/offers" element={<OffersPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/privacy-policy" element={<PrivacyPage />} />
          <Route path="/terms-of-service" element={<TermsPage />} />
          <Route path="/reservation" element={<ReservationPage />} />
          <Route path="/beauty" element={<BeautyLayout />}>
            <Route index element={<BeautyPage />} />
            <Route path="products" element={<ProductsPage />} />
            <Route path="services" element={<BeautyServicesPage />} />
            <Route path="gallery" element={<GalleryPage />} />
            <Route path="reservations" element={<ReservationPage />} />
          </Route>
          <Route path="/fashion" element={<FashionPage />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/cart" element={<WishlistPage />} />
            <Route path="/wishlist" element={<Navigate to="/cart" replace />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/change-password" element={<ChangePasswordPage />} />
          </Route>
        </Route>

        <Route element={<AdminRoute />}>
          <Route element={<Suspense fallback={<PageSpinner />}><AdminLayout /></Suspense>}>
            <Route path="/admin" element={<Navigate to="/admin/executive" replace />} />
            <Route path="/admin/dashboard-legacy" element={<AdminDashboardPage />} />
            <Route path="/admin/products" element={<AdminProductsPage />} />
            <Route path="/admin/handbags" element={<AdminHandbagsPage />} />
            <Route path="/admin/clothes" element={<AdminClothesPage />} />
            <Route path="/admin/inventory" element={<AdminInventoryPage />} />
            <Route path="/admin/inventory/:section" element={<AdminInventoryPage />} />
            <Route path="/admin/services" element={<AdminServicesPage />} />
            <Route path="/admin/gallery" element={<AdminGalleryPage />} />
            <Route path="/admin/offers" element={<AdminOffersPage />} />
            <Route path="/admin/banners" element={<AdminBannersPage />} />
            <Route path="/admin/reviews" element={<AdminReviewsPage />} />
            <Route path="/admin/users" element={<AdminUsersPage />} />
            <Route path="/admin/users/activity" element={<AdminActivityLogsPage />} />
            <Route path="/admin/invoices" element={<AdminInvoicesPage />} />
            <Route path="/admin/reservations" element={<AdminReservationsPage />} />
            <Route path="/admin/orders" element={<AdminOrdersPage />} />
            <Route path="/admin/slot-config" element={<AdminSlotConfigPage />} />
            <Route path="/admin/staging" element={<AdminStagingPage />} />
            <Route path="/admin/executive" element={<AdminExecutiveDashboardPage />} />
            <Route path="/admin/expenses" element={<AdminExpensesPage />} />
            <Route path="/admin/employees" element={<AdminEmployeesPage />} />
            <Route path="/admin/customers" element={<AdminCustomersPage />} />
            <Route path="/admin/customers/:kind/:id" element={<AdminCustomerProfilePage />} />

            {/* Shop-scoped admin views */}
            <Route path="/admin/beauty/orders" element={<Navigate to="/admin/orders" replace />} />
            <Route path="/admin/beauty/analytics" element={<AdminShopAnalyticsPage shop="beauty" />} />
            <Route path="/admin/beauty/service-sales" element={<AdminServiceSalesPage />} />
            <Route path="/admin/fashion/analytics" element={<AdminShopAnalyticsPage shop="fashion" />} />
            <Route path="/admin/fashion/categories" element={<AdminClothesCategoriesPage />} />
            <Route path="/admin/beauty/staging" element={<AdminStagingPage shop="beauty" />} />
            <Route path="/admin/beauty/gallery" element={<AdminGalleryPage shop="beauty" />} />
            <Route path="/admin/beauty/inventory" element={<AdminInventoryPage shop="beauty" />} />
            <Route path="/admin/beauty/inventory/:section" element={<AdminInventoryPage shop="beauty" />} />
            <Route path="/admin/fashion/inventory" element={<AdminInventoryPage shop="fashion" />} />
            <Route path="/admin/fashion/inventory/:section" element={<AdminInventoryPage shop="fashion" />} />
            <Route path="/admin/beauty/expenses" element={<AdminExpensesPage shop="beauty" />} />
            <Route path="/admin/fashion/expenses" element={<AdminExpensesPage shop="fashion" />} />
            <Route path="/admin/fashion/gallery" element={<AdminGalleryPage shop="fashion" />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <PageTracker />
      <InstallPrompt />
      <AppStatus />
      <RouteMeta />
    </AuthProvider>
    </ToastProvider>
    </AccentThemeProvider>
    </ThemeProvider>
    </LanguageProvider>
    </QueryClientProvider>
  )
}
