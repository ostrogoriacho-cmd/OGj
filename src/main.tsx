import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import { AuthProvider, useAuth } from './AuthContext';
import { UserDataProvider } from './UserDataContext';
import App from './App';
import LoginPage from './LoginPage';

function AppWithAuth() {
  const { currentUser } = useAuth();

  if (!currentUser) {
    return <LoginPage />;
  }

  return <App />;
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AuthProvider>
      <UserDataProvider>
        <AppWithAuth />
      </UserDataProvider>
    </AuthProvider>
  </React.StrictMode>
);
