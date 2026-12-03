import React, { Suspense, lazy, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Footer } from './components/layout/Footer';
import { Navbar } from './components/layout/Navbar';
import { SupportConcierge } from './components/layout/SupportConcierge';
import { HomePage } from './pages/HomePage';
import { authApi } from './services/apiClient';
import { User } from './types/api';

const TestDriveModal = lazy(() =>
  import('./components/booking/TestDriveModal').then((m) => ({ default: m.TestDriveModal })),
);
const VehicleDetailPage = lazy(() =>
  import('./pages/VehicleDetailPage').then((m) => ({ default: m.VehicleDetailPage })),
);
const LocationsPage = lazy(() =>
  import('./pages/LocationsPage').then((m) => ({ default: m.LocationsPage })),
);
const PaymentResultPage = lazy(() =>
  import('./pages/PaymentResultPage').then((m) => ({ default: m.PaymentResultPage })),
);
const AuthPage = lazy(() =>
  import('./pages/AuthPage').then((m) => ({ default: m.AuthPage })),
);
const MyOrdersPage = lazy(() =>
  import('./pages/MyOrdersPage').then((m) => ({ default: m.MyOrdersPage })),
);

const RouteFallback = () => (
  <div className="min-h-[60vh] flex items-center justify-center text-sm text-slate-400 pt-24">
    Đang tải...
  </div>
);

export function App() {
  const [user, setUser] = useState<User | null>(() => authApi.getStoredUser());
  const [testDriveOpen, setTestDriveOpen] = useState(false);
  const [defaultTestDriveModelId, setDefaultTestDriveModelId] = useState<string | undefined>();
  const [defaultTestDriveShowroomId, setDefaultTestDriveShowroomId] = useState<string | undefined>();

  const openTestDrive = (modelId?: string, showroomId?: string) => {
    setDefaultTestDriveModelId(modelId);
    setDefaultTestDriveShowroomId(showroomId);
    setTestDriveOpen(true);
  };

  return (
    <BrowserRouter>
      <div className="min-h-screen flex flex-col bg-white text-slate-900">
        <Navbar onOpenTestDrive={openTestDrive} user={user} />

        <div className="flex-1">
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<HomePage onOpenTestDrive={openTestDrive} />} />
              <Route
                path="/vehicles/:slug"
                element={<VehicleDetailPage onOpenTestDrive={openTestDrive} />}
              />
              <Route path="/locations" element={<LocationsPage />} />
              <Route path="/payment-result" element={<PaymentResultPage />} />
              <Route path="/auth" element={<AuthPage onAuthSuccess={setUser} />} />
              <Route
                path="/my-orders"
                element={
                  <MyOrdersPage user={user} onLogout={() => setUser(null)} mode="MY_ORDERS" />
                }
              />
              <Route
                path="/track-order"
                element={<MyOrdersPage user={user} onLogout={() => setUser(null)} mode="TRACK" />}
              />
            </Routes>
          </Suspense>
        </div>

        <Footer />
        <SupportConcierge onOpenTestDrive={() => openTestDrive()} />
        {testDriveOpen && (
          <Suspense fallback={null}>
            <TestDriveModal
              isOpen={testDriveOpen}
              onClose={() => setTestDriveOpen(false)}
              defaultModelId={defaultTestDriveModelId}
              defaultShowroomId={defaultTestDriveShowroomId}
            />
          </Suspense>
        )}
      </div>
    </BrowserRouter>
  );
}

export default App;
