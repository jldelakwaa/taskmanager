/** Exercise the same calendar controls used in the task dialog. */
export async function pickTaskDates(editor, start, end = start) {
  await editor.getByRole("button", { name: "Date range", exact: true }).click();
  const picker = editor.page().getByRole("dialog", { name: "Choose dates", exact: true });
  if (!start && !end) {
    await picker.getByRole("button", { name: "Clear", exact: true }).click();
    return;
  }
  async function choose(date) {
    const [year, month] = date.split("-");
    await picker.locator("select").nth(1).selectOption(year);
    await picker.locator("select").first().selectOption(String(Number(month)-1));
    await picker.locator('[data-day="' + date + '"] button').click();
  }
  await choose(start || end);
  if (start && start !== end) await choose(end);
  else await picker.getByRole("button", { name: start ? "Use this day" : "Due only", exact: true }).click();
  await picker.waitFor({state:"hidden"});
}
