import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./styles/global.css";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("找不到应用挂载节点");
}

createRoot(rootElement).render(<App />);
