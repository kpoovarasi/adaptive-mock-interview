import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

/** Fills in the start form and waits for the first question. */
async function startInterview(page: Page) {
  await page.goto("/start");
  await page.getByLabel("Name").fill("Test Student");
  await page.getByLabel("Email").fill(`e2e-${randomUUID()}@example.com`);
  await page.getByLabel("Target job role").fill("Python Developer");
  await page.getByLabel("Your skills").fill("Python, SQL");
  await page.getByRole("button", { name: "Start interview" }).click();
  await expect(page.getByText("Question 1 of 5, Python, beginner")).toBeVisible();
}

async function answer(page: Page, text: string) {
  await page.getByLabel("Your answer").fill(text);
  await page.getByRole("button", { name: "Submit answer" }).click();
}

test("a student completes an adaptive interview and gets a report", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Start interview" }).click();
  await expect(page).toHaveURL("/start");

  // An empty form explains what is missing and stays on the page.
  await page.getByRole("button", { name: "Start interview" }).click();
  await expect(page.getByLabel("Name")).toHaveAttribute("aria-invalid", "true");
  await expect(page).toHaveURL("/start");

  await startInterview(page);

  // Each answer, and what the adaptive rules must choose next.
  const steps = [
    { text: "STRONG first", next: "Question 2 of 5, Python, intermediate" },
    { text: "Poor second", next: "Question 3 of 5, Python, beginner" },
    // The third question in a row on one skill leads to the other skill.
    { text: "STRONG third", next: "Question 4 of 5, SQL, intermediate" },
    { text: "Poor fourth", next: "Question 5 of 5, SQL, beginner" },
  ];
  for (const { text, next } of steps) {
    await answer(page, text);
    // The next question replaces the last one, with no scores in between.
    await expect(page.getByText(next)).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(page.getByText(/Feedback for|Total score/)).toHaveCount(0);
  }

  // The last answer leads straight to the report.
  await page.getByLabel("Your answer").fill("STRONG fifth");
  await page.getByRole("button", { name: "Submit and finish" }).click();
  await expect(page).toHaveURL(/\/report\//);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Your Python Developer interview report",
  );
  await expect(page.getByText("Based on 5 answered questions.")).toBeVisible();
  await expect(page.getByText("6.2", { exact: true }).first()).toBeVisible(); // (9+2+9+2+9) / 5
  for (const text of ["Report strength", "Report weak area", "Report suggestion"]) {
    await expect(page.getByText(text)).toBeVisible();
  }

  // A finished interview can be read but not changed.
  await page.getByRole("link", { name: "Review my answers" }).click();
  await expect(page.getByText("STRONG fifth")).toBeVisible();
  await expect(page.getByLabel("Your answer")).toHaveCount(0);
  await expect(page.getByText("Feedback for a score of 9.")).toHaveCount(3);
  await expect(page.getByText("Feedback for a score of 2.")).toHaveCount(2);
});

test("suggests skills for the role, and still accepts typed ones", async ({ page }) => {
  await page.goto("/start");
  const skills = page.getByLabel("Your skills");
  const suggestion = (name: string) => page.getByRole("button", { name, exact: true });

  await page.getByLabel("Target job role").fill("Python Developer");
  await skills.fill("Rust, python");
  // A skill that is already typed counts as added, whatever its capital letters.
  await expect(suggestion("Python")).toHaveAttribute("aria-pressed", "true");
  await suggestion("Django").click();
  await expect(skills).toHaveValue("Rust, python, Django");
  await suggestion("Python").click();
  await expect(skills).toHaveValue("Rust, Django");

  // Another role brings other suggestions and keeps the chosen skills.
  await page.getByLabel("Target job role").fill("Frontend Developer");
  await expect(suggestion("React")).toBeVisible();
  await expect(suggestion("Django")).toHaveCount(0);
  await expect(skills).toHaveValue("Rust, Django");
  await page.setViewportSize({ width: 375, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test("a saved answer survives a busy AI and a page refresh", async ({ page }) => {
  await startInterview(page);
  const text = `STRONG BUSY-${randomUUID().slice(0, 8)}`;
  await answer(page, text);
  await expect(page.getByText("Your answer is saved. The AI is busy")).toBeVisible();
  await expect(page.getByRole("button", { name: /Try again in \d+s/ })).toBeDisabled();

  // Opening the page again continues the interview from the saved answer.
  await page.reload();
  await expect(page.getByText("Question 2 of 5, Python, intermediate")).toBeVisible();
  await page.getByRole("button", { name: "End interview and get my report" }).click();
  await page.getByRole("link", { name: "Review my answers" }).click();
  await expect(page.getByText(text)).toBeVisible();
});

test("another student cannot open the interview or its report", async ({ page, browser }) => {
  await startInterview(page);
  await answer(page, "STRONG private answer");
  await page.getByRole("button", { name: "End interview and get my report" }).click();
  await expect(page.getByText("Based on 1 answered question.")).toBeVisible();
  const reportPath = new URL(page.url()).pathname;

  const other = await (await browser.newContext()).newPage();
  await startInterview(other); // signed in, but as somebody else
  await other.goto(reportPath);
  await expect(other.getByText("We could not find this report in this browser.")).toBeVisible();
  await other.goto(reportPath.replace("/report/", "/interview/"));
  await expect(other.getByText("We could not find this interview in this browser.")).toBeVisible();
  await expect(other.getByText("STRONG private answer")).toHaveCount(0);
  await other.context().close();
});

test("fits a phone screen without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  const expectNoOverflow = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  await page.goto("/");
  await expectNoOverflow();
  await startInterview(page);
  await expectNoOverflow();
  await answer(page, `STRONG ${"x".repeat(300)}`);
  await expect(page.getByText("Question 2 of 5")).toBeVisible();
  await expectNoOverflow();
  await page.getByRole("button", { name: "End interview and get my report" }).click();
  await expect(page.getByText("Based on 1 answered question.")).toBeVisible();
  await expectNoOverflow();
  await page.getByRole("link", { name: "Review my answers" }).click();
  await expect(page.getByText("Feedback for a score of 9.")).toBeVisible();
  await expectNoOverflow();
});
