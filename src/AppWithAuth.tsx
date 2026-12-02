import { AuthProvider, useAuth } from './AuthContext';
import App from './App';
import LoginPage from './LoginPage';

function AppWithAuth() {
  const { currentUser } = useAuth();

  if (!currentUser) {
    return <LoginPage />;
  }

  return <App />;
}

function Root() {
  return (
    <AuthProvider>
      <AppWithAuth />
    </AuthProvider>
  );
}

export default Root;
