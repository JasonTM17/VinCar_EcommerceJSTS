import React, { useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { TestDriveModal } from './components/booking/TestDriveModal';
import { Footer } from './components/layout/Footer';
import { Navbar } from './components/layout/Navbar';
import { SupportConcierge } from './components/layout/SupportConcierge';
import { AuthPage } from './pages/AuthPage';
import { HomePage } from './pages/HomePage';
import { LocationsPage } from './pages/LocationsPage';
import { MyOrdersPage } from './pages/MyOrdersPage';
import { PaymentResultPage } from './pages/PaymentResultPage';
import { VehicleDetailPage } from './pages/VehicleDetailPage';
import { authApi } from './services/apiClient';
import { User } from './types/api';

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
        </div>

        <Footer />
        <SupportConcierge onOpenTestDrive={() => openTestDrive()} />
        <TestDriveModal
          isOpen={testDriveOpen}
          onClose={() => setTestDriveOpen(false)}
          defaultModelId={defaultTestDriveModelId}
          defaultShowroomId={defaultTestDriveShowroomId}
        />
      </div>
    </BrowserRouter>
  );
}

export default App;
