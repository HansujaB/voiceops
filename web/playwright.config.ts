import { defineConfig } from "@playwright/test";
export default defineConfig({
  use: { baseURL: process.env.WEB_URL || "http://127.0.0.1:3000" },
  projects: [
    { name: "desktop" },
    { name: "mobile", use: { viewport: { width: 390, height: 844 } } },
  ],
});
