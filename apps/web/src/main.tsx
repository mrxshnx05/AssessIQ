/**
 * Minimal bootstrap shell (TASK-02).
 * The app shell, tokens and router arrive with TASK-13.
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

function App(): React.JSX.Element {
  return <main>SMVEC Assess is starting. The portal arrives in Spec 01, TASK-13.</main>;
}

const container = document.getElementById("root");
if (container === null) {
  throw new Error("Root element #root not found");
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
