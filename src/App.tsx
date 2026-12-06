import React, { Suspense, lazy, useState, useEffect } from 'react';

// --- 1. Route Imports (Code-Split) ---
const Index = lazy(() => import('./routes/index'));
const AdminLogin = lazy(() => import('./routes/admin-login'));
const Approvals = lazy(() => import('./routes/approvals'));
const Availability = lazy(() => import('./routes/availability'));
const Calendar = lazy(() => import('./routes/calendar'));
const Customers = lazy(() => import('./routes/customers'));
const Deliveries = lazy(() => import('./routes/deliveries'));
const DueProducts = lazy(() => import('./routes/due-products'));
const Inventory = lazy(() => import('./routes/inventory'));
const Login = lazy(() => import('./routes/login'));
const Rentals = lazy(() => import('./routes/rentals'));
const Reports = lazy(() => import('./routes/reports'));
const ReturnItems = lazy(() => import('./routes/return-items'));
const Settings = lazy(() => import('./routes/settings'));
const SignupPage = lazy(() => import('./routes/signup'));
const ReceptionSignupPage = lazy(() => import('./routes/reception-signup'));
const CustomerDetailPage = lazy(() => import('./routes/customer-detail'));


// --- 1. Custom Link Component ---
// Replaces TanStack's <Link>. Updates the URL via the History API without page reloads.
export const Link = ({ to, children, className, onClick }: { to: string, children: React.ReactNode, className?: string, onClick?: () => void }) => {
  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    window.history.pushState({}, '', to);
    
    // Manually dispatch a popstate event to notify the App component
    const navEvent = new PopStateEvent('popstate');
    window.dispatchEvent(navEvent);

    if (onClick) {
      onClick();
    }
  };

  return (
    <a href={to} onClick={handleClick} className={className}>
      {children}
    </a>
  );
};

const NotFound = () => <div><h1>404</h1><p>Page not found.</p></div>;

// --- 3. Main App Component ---
export default function App() {
  // Track the current path in React state
  const [currentPath, setCurrentPath] = useState(window.location.pathname);

  useEffect(() => {
    const handleLocationChange = () => {
      setCurrentPath(window.location.pathname);
    };

    // Listen for browser back/forward buttons and custom Link clicks
    window.addEventListener('popstate', handleLocationChange);
    return () => window.removeEventListener('popstate', handleLocationChange);
  }, []);

  // --- 4. Route Matching ---
  let content: React.ReactNode = <NotFound />;

  const exactRoutes: Record<string, React.ReactNode> = {
    '/': <Index />,
    '/admin-login': <AdminLogin />,
    '/approvals': <Approvals />,
    '/availability': <Availability />,
    '/calendar': <Calendar />,
    '/customers': <Customers />,
    '/deliveries': <Deliveries />,
    '/due-products': <DueProducts />,
    '/inventory': <Inventory />,
    '/login': <Login />,
    '/rentals': <Rentals />,
    '/reports': <Reports />,
    '/return-items': <ReturnItems />,
    '/settings': <Settings />,
    '/signup': <SignupPage />,
    '/reception-signup': <ReceptionSignupPage />,
  };

  if (exactRoutes[currentPath]) {
    content = exactRoutes[currentPath];
  } else {
    // Dynamic route matching (e.g /customers/123)
    const customerMatch = currentPath.match(/^\/customers\/([^/]+)$/);
    if (customerMatch) {
      content = <CustomerDetailPage id={decodeURIComponent(customerMatch[1])} />;
    }
  }

  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
          Loading...
        </div>
      }
    >
      {content}
    </Suspense>
  );
}