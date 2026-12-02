const form = document.querySelector("#order-form");
const orders = document.querySelector("#orders");
const total = document.querySelector("#total");
let runningTotal = 0;

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const item = document.querySelector("#item");
  const size = document.querySelector("#size");
  const quantity = document.querySelector("#quantity");
  const count = Number(quantity.value);
  const price = Number(item.value) + Number(size.value);
  const empty = orders.querySelector(".empty");
  if (empty) empty.remove();
  const row = document.createElement("li");
  row.textContent = item.options[item.selectedIndex].text + " / " + size.options[size.selectedIndex].text + " x " + count;
  orders.append(row);
  runningTotal += price * count;
  total.textContent = "Total: \u20B1" + runningTotal;
});

