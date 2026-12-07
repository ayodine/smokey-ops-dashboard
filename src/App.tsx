import React from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { ThemeProvider } from '@/context/ThemeContext'
import { WarehouseProvider } from '@/context/WarehouseContext'
import { SmokeyOpsProvider } from '@/context/SmokeyOpsContext'
import { AppShell } from '@/components/layout/AppShell'

// Inventory Domain
import { RawInventoryPage } from '@/features/inventory/RawInventoryPage'
import { PackagingInventoryPage } from '@/features/inventory/PackagingInventoryPage'
import { SalesInventoryPage } from '@/features/inventory/SalesInventoryPage'
import { StockMovementsPage } from '@/features/inventory/StockMovementsPage'
import { SuppliersPage } from '@/features/inventory/SuppliersPage'

// Production Domain
import { ProductionBatchesPage } from '@/features/production/ProductionBatchesPage'
import { PackagingExecutionPage } from '@/features/production/PackagingExecutionPage'
import { KitchenTasksPage } from '@/features/production/KitchenTasksPage'

// Logistics Domain
import { LogisticsBoardPage } from '@/features/logistics/LogisticsBoardPage'
import { DeliverySchedulePage } from '@/features/logistics/DeliverySchedulePage'
import { DeliveryTeamPage } from '@/features/logistics/DeliveryTeamPage'
import { RiderAuditPage } from '@/features/logistics/RiderAuditPage'
import { StorePickupPage } from '@/features/logistics/StorePickupPage'
import { ThirdPartyLogisticsPage } from '@/features/logistics/ThirdPartyLogisticsPage'
import { ExternalThirdPartyPage } from '@/features/logistics/ExternalThirdPartyPage'
import { RiderDashboardPage } from '@/features/logistics/RiderDashboardPage'
import { DeliveryZonesPage } from '@/features/logistics/DeliveryZonesPage'

// Overview Domain
import { AccountHomePage } from '@/features/overview/AccountHomePage'

// Sales & Promo Domains
import { WebsiteOrdersPage } from '@/features/sales/WebsiteOrdersPage'
import { AbandonedCartsPage } from '@/features/sales/AbandonedCartsPage'
import { PaymentsPage } from '@/features/sales/PaymentsPage'
import { CustomersPage } from '@/features/sales/CustomersPage'
import { HomepageBannersPage } from '@/features/sales/HomepageBannersPage'
import { PopupBannersPage } from '@/features/sales/PopupBannersPage'
import { DiscountPromoCodesPage } from '@/features/promo/DiscountPromoCodesPage'
import { OfferPromoPage } from '@/features/promo/OfferPromoPage'

// Admin Domain
import { ManageAccountsPage } from '@/features/admin/ManageAccountsPage'
import { CreateAccountPage } from '@/features/admin/CreateAccountPage'
import { ManageOfficesPage } from '@/features/admin/ManageOfficesPage'

// Support & Incident Domain
import { SupportHelpDeskPage } from '@/features/support/SupportHelpDeskPage'

// Auth Screen Domain (shadcn /components/ui)
import AuthSectionThree from '@/components/ui/auth-section-3'

export function App() {
  return (
    <ThemeProvider>
      <WarehouseProvider>
        <SmokeyOpsProvider>
          <BrowserRouter>
            <Routes>
              {/* Full-screen Authentication Screen (outside AppShell) */}
              <Route path="/auth" element={<AuthSectionThree />} />
              <Route path="/login" element={<AuthSectionThree />} />

              <Route path="/" element={<AppShell />}>
                {/* Default Landing Page directs to Account Overview */}
                <Route index element={<Navigate to="/overview" replace />} />
                <Route path="overview" element={<AccountHomePage />} />

                {/* 0. SALES DOMAIN */}
                <Route path="sales" element={<Navigate to="/sales/orders" replace />} />
                <Route path="sales/orders" element={<WebsiteOrdersPage />} />
                <Route path="sales/website-orders" element={<Navigate to="/sales/orders" replace />} />
                <Route path="sales/abandoned-carts" element={<AbandonedCartsPage />} />
                <Route path="sales/payments" element={<PaymentsPage />} />
                <Route path="sales/customers" element={<CustomersPage />} />
                <Route path="customers" element={<Navigate to="/sales/customers" replace />} />
                <Route path="sales/banners" element={<Navigate to="/promo/banners" replace />} />

                {/* 0b. PROMO & BANNER DOMAIN */}
                <Route path="promo" element={<Navigate to="/promo/codes" replace />} />
                <Route path="promo/codes" element={<DiscountPromoCodesPage />} />
                <Route path="promo/banners" element={<HomepageBannersPage />} />
                <Route path="promo/popups" element={<PopupBannersPage />} />
                <Route path="promo/offers" element={<OfferPromoPage />} />

                {/* 1. INVENTORY DOMAIN */}
                <Route path="inventory" element={<Navigate to="/inventory/raw" replace />} />
                <Route path="inventory/raw" element={<RawInventoryPage />} />
                <Route path="inventory/packaging" element={<PackagingInventoryPage />} />
                <Route path="inventory/sales" element={<SalesInventoryPage />} />
                <Route path="inventory/movements" element={<StockMovementsPage />} />
                <Route path="inventory/suppliers" element={<SuppliersPage />} />

                {/* 2. PRODUCTION DOMAIN */}
                <Route path="production" element={<Navigate to="/production/batches" replace />} />
                <Route path="production/batches" element={<ProductionBatchesPage />} />
                <Route path="production/packaging" element={<PackagingExecutionPage />} />
                <Route path="production/tasks" element={<KitchenTasksPage />} />

                {/* 3. LOGISTICS DOMAIN */}
                <Route path="logistics" element={<Navigate to="/logistics/board" replace />} />
                <Route path="logistics/board" element={<LogisticsBoardPage />} />
                <Route path="logistics/schedule" element={<DeliverySchedulePage />} />
                <Route path="logistics/zones" element={<DeliveryZonesPage />} />
                <Route path="logistics/riders" element={<DeliveryTeamPage />} />
                <Route path="logistics/riders/audit" element={<RiderAuditPage />} />
                <Route path="logistics/riders/:riderId/audit" element={<RiderAuditPage />} />
                <Route path="logistics/rider-portal" element={<RiderDashboardPage />} />
                <Route path="rider" element={<Navigate to="/logistics/rider-portal" replace />} />
                <Route path="logistics/pickup" element={<StorePickupPage />} />
                <Route path="logistics/third-party" element={<ThirdPartyLogisticsPage />} />
                <Route path="logistics/external-third-party" element={<ExternalThirdPartyPage />} />

                {/* 4. SUPER ADMIN & ACCOUNT MANAGEMENT */}
                <Route path="accounts" element={<ManageAccountsPage />} />
                <Route path="accounts/create" element={<CreateAccountPage />} />
                <Route path="accounts/new" element={<CreateAccountPage />} />
                <Route path="accounts/profile/:email?" element={<ManageAccountsPage />} />
                <Route path="accounts/route/:email?" element={<ManageAccountsPage />} />
                <Route path="accounts/matrix" element={<ManageAccountsPage />} />
                <Route path="accounts/matrix/create" element={<ManageAccountsPage />} />
                <Route path="accounts/scopes/create" element={<ManageAccountsPage />} />
                <Route path="admin/accounts" element={<ManageAccountsPage />} />

                {/* 5. OFFICE & REGIONAL HUB MANAGEMENT */}
                <Route path="offices" element={<ManageOfficesPage />} />
                <Route path="offices/register" element={<ManageOfficesPage />} />
                <Route path="offices/create" element={<ManageOfficesPage />} />
                <Route path="offices/edit/:id" element={<ManageOfficesPage />} />
                <Route path="admin/offices" element={<ManageOfficesPage />} />

                {/* 6. SUPPORT & HELP DESK */}
                <Route path="support" element={<SupportHelpDeskPage />} />

                {/* Catch-all Fallback */}
                <Route path="*" element={<Navigate to="/overview" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </SmokeyOpsProvider>
      </WarehouseProvider>
    </ThemeProvider>
  )
}
export default App
