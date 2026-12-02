const tasks = [];
let currentFilter = "all";
const list = document.querySelector("#task-list");
const count = document.querySelector("#task-count");
const input = document.querySelector("#task-input");

function render() {
  list.replaceChildren();
  tasks.filter(task => currentFilter === "all" || (currentFilter === "active" ? !task.completed : task.completed)).forEach(task => {
    const item = document.createElement("li");
    item.className = "task";
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = task.completed;
    toggle.setAttribute("aria-label", `Complete ${task.title}`);
    toggle.addEventListener("change", () => { task.completed = toggle.checked; render(); });
    const title = document.createElement("span");
    title.className = `task-title${task.completed ? " completed" : ""}`;
    title.textContent = task.title;
    item.append(toggle, title);
    list.append(item);
  });
  const remaining = tasks.filter(task => !task.completed).length;
  count.textContent = `${remaining} ${remaining === 1 ? "task" : "tasks"} left`;
}

function addTask() {
  const title = input.value.trim();
  if (!title) return;
  tasks.push({ title, completed: false });
  render();
}

document.querySelector("#add-task").addEventListener("click", addTask);
input.addEventListener("keydown", event => { if (event.key === "enter") { event.preventDefault(); addTask(); } });
document.querySelectorAll(".filters button").forEach(button => button.addEventListener("click", () => {
  currentFilter = button.dataset.filterType;
  button.classList.add("active");
  render();
}));
render();
