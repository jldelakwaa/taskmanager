/** Display-only numbers for legacy tasks: reserve saved roots and use stable IDs for the rest. */
/** @param {{id:string,wbs?:string}[]} tasks */
export function projectWbsNumbers(tasks) {
  /** @type {Record<string,string>} */
  const numbers = {};
  const roots = new Set(tasks.filter((task) => task.wbs).map((task) => Number(task.wbs.split(".")[0])));
  let next = 1;
  for (const task of [...tasks].sort((a, b) => a.id.localeCompare(b.id))) {
    if (task.wbs) {
      numbers[task.id] = task.wbs;
      continue;
    }
    while (roots.has(next)) next++;
    numbers[task.id] = String(next);
    roots.add(next++);
  }
  return numbers;
}
/** @template {{id:string,wbs?:string}} T
 * @param {T[]} tasks
 * @param {Record<string,string>} numbers */
export function sortProjectTasks(tasks, numbers) {
  return [...tasks].sort(
    (a, b) =>
      (numbers[a.id] || a.wbs || "").localeCompare(numbers[b.id] || b.wbs || "", undefined, {
        numeric: true,
      }) || a.id.localeCompare(b.id),
  );
}

/** @param {{id:string,wbs?:string}[]} tasks */
export function nextProjectWbs(tasks) {
  const numbers = projectWbsNumbers(tasks);
  return String(Object.values(numbers).reduce((max, n) => Math.max(max, Number(n.split(".")[0])), 0) + 1);
}

/** @template T
 * @param {T[]} rows
 * @param {number} from
 * @param {number} to */
export function moveProjectRow(rows, from, to) {
  const ordered = [...rows];
  ordered.splice(to, 0, ...ordered.splice(from, 1));
  return ordered;
}
