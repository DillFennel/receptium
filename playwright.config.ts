// Это настройки автоматических браузерных тестов
// Playwright позволяет управлять браузером и имитировать действия пользователя
import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e", // тут лежат тесты
  fullyParallel: false, // выполняем последовательно
  workers: 1,
  timeout: 60000,
  // Адрес тестируемого сайта: 127.0.0.1:3100
  use: { baseURL: "http://127.0.0.1:3100", trace: "retain-on-failure" },
  // Тест запускается 2 раза, в desktop и mobile
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 1000 },
      },
    },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  // Автоматический запуск сервера перед тестами
  webServer: {
    command: "node scripts/test-server.ts",
    url: "http://127.0.0.1:3100/api/v1/ingredients", // health-check
    reuseExistingServer: false,
    timeout: 60000,
  },
});
