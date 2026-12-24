/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { BrandingProvider } from './context/BrandingContext';
import { CartProvider } from './context/CartContext';
import { ToastProvider } from './context/ToastContext';
import { ProtectedRoute } from './components/staff/ProtectedRoute';
import { MenuPage } from './pages/MenuPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { OrderConfirmationPage } from './pages/OrderConfirmationPage';
import { TrackOrderPage } from './pages/TrackOrderPage';
import { SetupGuidePage } from './pages/SetupGuidePage';
import { LoginPage } from './pages/staff/LoginPage';
import { DashboardPage } from './pages/staff/DashboardPage';
import { OrdersPage } from './pages/staff/OrdersPage';
import { MenuManagementPage } from './pages/staff/MenuManagementPage';
import { CategoriesPage } from './pages/staff/CategoriesPage';
import { TablesPage } from './pages/staff/TablesPage';
import { CustomersPage } from './pages/staff/CustomersPage';
import { SettingsPage } from './pages/staff/SettingsPage';
import { DEFAULT_RESTAURANT_SLUG } from './lib/format';

function RootRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/menu/${DEFAULT_RESTAURANT_SLUG}${search}`} replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <BrandingProvider>
          <CartProvider>
            <ToastProvider>
              <Routes>
                {/* Public Customer Routes */}
                <Route path="/" element={<RootRedirect />} />
                <Route path="/menu/karachi-foods" element={<MenuPage />} />
                <Route path="/checkout" element={<CheckoutPage />} />
                <Route path="/order-confirmation" element={<OrderConfirmationPage />} />
                <Route path="/track" element={<TrackOrderPage />} />
                <Route path="/setup" element={<SetupGuidePage />} />

                {/* Staff Authentication */}
                <Route path="/login" element={<LoginPage />} />

                {/* Protected Staff Routes */}
                <Route
                  path="/dashboard"
                  element={
                    <ProtectedRoute>
                      <DashboardPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/kitchen"
                  element={
                    <ProtectedRoute>
                      <OrdersPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/orders"
                  element={
                    <ProtectedRoute>
                      <OrdersPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/menu-management"
                  element={
                    <ProtectedRoute>
                      <MenuManagementPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/categories"
                  element={
                    <ProtectedRoute>
                      <CategoriesPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/tables"
                  element={
                    <ProtectedRoute>
                      <TablesPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/customers"
                  element={
                    <ProtectedRoute requireAdmin>
                      <CustomersPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/settings"
                  element={
                    <ProtectedRoute>
                      <SettingsPage />
                    </ProtectedRoute>
                  }
                />

                {/* Fallback */}
                <Route path="*" element={<RootRedirect />} />
              </Routes>
            </ToastProvider>
          </CartProvider>
        </BrandingProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
