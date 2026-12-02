import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

// React.StrictMode is left off on purpose: in development it mounts effects
// twice, which would open and close the peer connection twice.
createRoot(root).render(<App />);
