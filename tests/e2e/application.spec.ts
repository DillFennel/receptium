import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
test("text → confirmation → required ingredient → recipe → favorites and editable review", async ({
  page,
}, info) => {
  mkdirSync("artifacts", { recursive: true });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Найти рецепты" }),
  ).toBeVisible();
  await page.screenshot({
    path: "artifacts/" + info.project.name + "-home.png",
    fullPage: true,
  });
  await page
    .getByLabel("Ваш запрос", { exact: true })
    .fill("Есть куриные яйца и репчатый лук. Хочу без молока.");
  await page
    .getByRole("button", { name: "Разобрать запрос", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Проверьте продукты");
  await expect(page.locator(".include .ingredient-chips")).toContainText(
    "Яйцо куриное",
  );
  await expect(page.locator(".exclude .ingredient-chips")).toContainText(
    "Молоко",
  );
  await page.getByLabel("Обязательно в рецепте").first().check();
  await page.getByRole("button", { name: "Найти рецепты" }).click();
  await expect(page).toHaveURL(/\/recipes\/search\?/);
  await expect(page.locator('option[value="missing"]').first()).toBeAttached();
  await expect(page.locator(".recipe-card").first()).toBeVisible();
  await expect(page.locator(".results-toolbar")).not.toContainText("Обновляем");
  await page.screenshot({
    path: "artifacts/" + info.project.name + "-results.png",
    fullPage: true,
  });
  await page
    .locator(".recipe-card")
    .first()
    .getByRole("link", { name: /Открыть рецепт/ })
    .click();
  await expect(
    page.getByRole("heading", { name: "Шаг за шагом" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Добавить в избранное", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Удалить из избранного", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Оценить на 4", exact: true }).click();
  await page
    .getByLabel("Отзыв необязательно")
    .fill("Получилось вкусно! <script>window.injected=true</script>");
  await page
    .getByRole("button", { name: "Оставить оценку", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("сохранена");
  await expect(page.locator(".reviews-list")).toContainText(
    "<script>window.injected=true</script>",
  );
  expect(await page.evaluate(() => "injected" in window)).toBe(false);
  await page.getByRole("button", { name: "Оценить на 5", exact: true }).click();
  await page
    .getByLabel("Отзыв необязательно")
    .fill("Получилось вкусно! Обязательно приготовлю ещё.");
  await page
    .getByRole("button", { name: "Обновить оценку", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("сохранена");
  const recipeUrl = page.url();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Оценить на 5", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.evaluate(() => {
    (document.activeElement as HTMLElement)?.blur();
    window.scrollTo(0, 0);
  });
  await page.screenshot({
    path: "artifacts/" + info.project.name + "-recipe.png",
    fullPage: true,
  });
  await page.getByRole("link", { name: "Избранное", exact: true }).click();
  await expect(page.locator(".recipe-card")).toHaveCount(1);
  await page.reload();
  await expect(page.locator(".recipe-card")).toHaveCount(1);
  await page.goto(recipeUrl);
  await page
    .getByRole("button", { name: "Удалить оценку и отзыв", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("удалены");
  await expect(
    page.getByRole("button", { name: "Удалить из избранного", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
test("exclusions take priority in parsed text and manual selection", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByLabel("Ваш запрос", { exact: true })
    .fill("Есть рис и молоко. Хочу без риса.");
  await page.getByRole("button", { name: "Разобрать запрос" }).click();
  const search = page.getByRole("button", { name: "Найти рецепты" });
  await expect(page.locator(".exclude .ingredient-chips")).toContainText("Рис");
  await expect(page.locator(".include .ingredient-chips")).not.toContainText(
    "Рис",
  );
  await expect(search).toBeEnabled();
  await page.getByLabel("Обязательно в рецепте").check();
  await page.reload();
  await expect(page.getByLabel("Обязательно в рецепте")).toBeChecked();
  await page
    .locator(".exclude")
    .getByRole("button", { name: "Выбрать из списка" })
    .click();
  await page.getByRole("dialog").getByLabel("Молоко", { exact: true }).check();
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await expect(page.locator(".include .ingredient-chips")).toHaveCount(0);
  await search.click();
  await expect(page).toHaveURL(/\/recipes\/search\?exclude=/);
  await expect(page.locator('option[value="missing"]')).toHaveCount(0);
  expect(new URL(page.url()).searchParams.has("required")).toBe(false);
  await expect(page.locator(".exclude .ingredient-chips")).toContainText("Рис");
  await expect(page.locator(".exclude .ingredient-chips")).toContainText(
    "Молоко",
  );
});
test("manual choice by alias survives a late model response", async ({
  page,
}) => {
  await page.goto("/");
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/ai/parse-query", async (route) => {
    const response = await route.fetch();
    await pending;
    await route.fulfill({ response });
  });
  await page.getByLabel("Ваш запрос", { exact: true }).fill("Есть яйца");
  const parse = page.getByRole("button", { name: "Разобрать запрос" });
  await parse.click();
  try {
    await page.locator(".include .add-ingredient").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("searchbox").fill("лавровый лист");
    await dialog.getByLabel("Лист лавровый", { exact: true }).check();
    await dialog.getByRole("button", { name: "Готово" }).click();
  } finally {
    release();
  }
  await expect(parse).toBeEnabled();
  await expect(page.locator(".include .ingredient-chips")).toContainText(
    "Лист лавровый",
  );
});
test("model failure preserves text and manual selection remains usable; mobile picker fits viewport", async ({
  page,
}) => {
  await page.goto("/");
  await page.route("**/api/v1/ai/parse-query", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        error: {
          code: "MODEL_UNAVAILABLE",
          message: "Модель временно недоступна. Выберите продукты вручную.",
        },
      }),
    }),
  );
  await page.getByLabel("Ваш запрос", { exact: true }).fill("Есть яйца");
  await page
    .getByRole("button", { name: "Разобрать запрос", exact: true })
    .click();
  await expect(page.locator('.message[role="alert"]')).toContainText(
    "недоступна",
  );
  await expect(page.getByLabel("Ваш запрос", { exact: true })).toHaveValue(
    "Есть яйца",
  );
  await page
    .locator(".include")
    .getByRole("button", { name: "Выбрать из списка" })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page
    .getByRole("dialog")
    .getByLabel("Яйцо куриное", { exact: true })
    .check();
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await page.getByLabel("Обязательно в рецепте").check();
  await page.getByRole("button", { name: "Найти рецепты" }).click();
  await expect(page.locator(".recipe-card").first()).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("two quick favorites share a session and removing the last one returns to the previous page", async ({
  page,
}) => {
  await page.route("**/api/v1/ingredients", (route) => route.abort());
  await page.goto("/recipes?page_size=2");
  const cards = page.locator(".recipe-card");
  const add = cards.getByRole("button", { name: "Добавить в избранное" });
  await expect(add).toHaveCount(2);
  // Нажимаем обе кнопки до получения первого ответа.
  await add.evaluateAll((buttons) => {
    for (const button of buttons) (button as HTMLButtonElement).click();
  });
  await expect(
    cards.getByRole("button", { name: "Удалить из избранного" }),
  ).toHaveCount(2);
  await page.goto("/favorites?page_size=1");
  const firstTitle = await cards.locator("h3").innerText();
  await page.getByRole("button", { name: /Далее/ }).click();
  await expect(page.getByText("Страница 2 из 2")).toBeVisible();
  await page.getByRole("button", { name: "Удалить из избранного" }).click();
  await expect(page.getByText("Страница 1 из 1")).toBeVisible();
  await expect(cards.locator("h3")).toHaveText(firstTitle);
  await expect(page).toHaveURL(/\/favorites\?page_size=1$/);
});

test("catalog and recipe work with JavaScript disabled: content is server rendered", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto("http://127.0.0.1:3100/recipes");
    await expect(page.locator(".recipe-card")).toHaveCount(12);
    const href = await page
      .locator(".recipe-card h3 a")
      .first()
      .getAttribute("href");
    await page.goto("http://127.0.0.1:3100" + href);
    await expect(
      page.getByRole("heading", { name: "Шаг за шагом" }),
    ).toBeVisible();
    await expect(page.locator(".ingredients-sheet li").first()).toBeVisible();
  } finally {
    await context.close();
  }
});
