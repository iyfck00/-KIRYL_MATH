import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "/-KIRYL_MATH/",
  plugins: [react()],
  build: { sourcemap: false },
});
