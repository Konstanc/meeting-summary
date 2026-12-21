import { AppRoutes } from "./routes";
import { AuthProvider, useOptionalAuth } from "./auth/AuthContext";

/**
 * Renders the route tree. If no AuthProvider is present (e.g. when tests mount App
 * directly inside a router), App supplies one so boot /auth/me still runs.
 */
export function App() {
  const auth = useOptionalAuth();
  if (auth) {
    return <AppRoutes />;
  }
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}

export default App;
