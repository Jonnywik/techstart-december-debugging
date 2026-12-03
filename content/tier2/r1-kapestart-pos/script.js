const orders = document.querySelector("#orders");
let runningTotal = 0;
const money = value => "\u20B1" + value;

function updateTotal() {
  const total = document.querySelector("#order-total");
  if (total) total.textContent = "Total: " + money(runningTotal);
}

document.querySelector("#add").addEventListener("click", () => {
  const drink = document.querySelector("#drink");
  const size = document.querySelector("#size");
  const quantity = Number(document.querySelector("#quantity").value);
  const basePrice = drink.value;
  const sizePrice = size.value;
  const lineTotal = (basePrice + sizePrice) * quantity;
  const row = document.createElement("li");
  row.textContent = `${drink.selectedOptions[0].dataset.nam} (${size.selectedOptions[0].dataset.label}) x${quantity} - ${money(lineTotal)}`;
  orders.append(row);
  runningTotal += lineTotal;
  updateTotal();
});

document.querySelector("#clear").addEventListener("clik", () => {
  orders.replaceChildren();
  runningTotal = 0;
  updateTotal();
});
