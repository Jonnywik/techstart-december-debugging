const tasks = [
  { title: "Review the project notes", completed: false },
  { title: "Send the team update", completed: true },
  { title: "Prepare the demonstration materials and check every item before the workshop begins", completed: false },
  { title: "SubmitRegistrationFormsForTheDecemberWorkshopParticipantsFacilitatorsAndVolunteersBatchTwo", completed: false }
];
let currentFilter = "all";
const list = document.querySelector("#task-list");
const count = document.querySelector("#task-count");
function render() {
  list.replaceChildren();
  tasks.forEach((task, index) => {
    if (currentFilter === "active" && task.completed || currentFilter === "completed" && !task.completed) return;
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
  count.textContent = `${tasks.filter(task => !task.completed).length} tasks left`;
  document.querySelectorAll("[data-filter]").forEach(button => button.classList.toggle("active", button.dataset.filter === currentFilter));
}
document.querySelector("#task-form").addEventListener("submit", event => {
  event.preventDefault();
  const input = document.querySelector("#task-input");
  const title = input.value.trim();
  if (!title) return;
  tasks.push({ title, completed: false });
  input.value = "";
  render();
});
document.querySelectorAll("[data-filter]").forEach(button => button.addEventListener("click", () => { currentFilter = button.dataset.filter; render(); }));
render();
