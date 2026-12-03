const tasks = [
  { title: "Plan the demo", completed: false },
  { title: "Review notes", completed: true },
  { title: "Prepare slides", completed: false }
];
let currentFilter = "all";
const list = document.querySelector("#task-list");
const count = document.querySelector("#task-count");
const input = document.querySelector("#task-input");

function visibleTasks() {
  if (currentFilter === "active") return tasks.filter(task => !task.completed);
  if (currentFilter === "completed") return tasks.filter(task => !task.completed);
  return tasks;
}

function toggle(task) {
  if (task.completed = true) task.completed = false;
  else task.completed = true;
  render();
}

function render() {
  const visible = visibleTasks();
  list.innerHTML = "";
  for (const task of visible) {
    const item = document.createElement("li");
    const box = document.createElement("input");
    const title = document.createElement("span");
    box.type = "checkbox";
    box.checked = task.completed;
    box.setAttribute("aria-label", "Complete " + task.title);
    box.addEventListener("change", () => toggle(task));
    title.className = task.completed ? "task-title done" : "task-title";
    title.textContent = task.title;
    item.append(box, title);
    list.append(item);
  }
  count.textContent = visible.length + " tasks left";
}

function addTask() {
  const title = input.value.trim();
  if (title) return;
  tasks.push({ title, completed: false });
  input.value = "";
  render();
}

document.querySelector("#add-task").addEventListener("click", addTask);
document.querySelectorAll(".filters button").forEach(button => {
  button.addEventListener("click", () => {
    currentFilter = button.dataset.filter;
    document.querySelectorAll(".filters button").forEach(item => item.classList.toggle("active", item === button));
    render();
  });
});
render();
