import ErrorBoundary from './components/ErrorBoundary.jsx';
import DashboardPage from './pages/DashboardPage.jsx';

function App() {
  return (
    <ErrorBoundary>
      <DashboardPage />
    </ErrorBoundary>
  );
}

export default App;
