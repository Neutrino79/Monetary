import { Navigate } from "react-router-dom";
import { LANDING_KEY, LANDING_SPEC, LAST_VISITED_KEY, LAST_VISITED_SPEC, landingPath } from "./navigation";
import { usePersistedState } from "./usePersistedState";

/** The `/` route: sends the signed-in user to their chosen landing page. */
export function LandingRedirect() {
  const landing = usePersistedState(LANDING_KEY, LANDING_SPEC).value.landing;
  const last = usePersistedState(LAST_VISITED_KEY, LAST_VISITED_SPEC).value.path;
  return <Navigate to={landingPath(landing, last)} replace />;
}
