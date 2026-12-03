const bill = document.querySelector("#bill");
const people = document.querySelector("#people");
const fee = document.querySelector("#fee");
const result = document.querySelector("#result");
const tipButtons = document.querySelectorAll(".tips button");
let tip = 0;

function render() {
  const count = Math.max(1, Number(people.value) || 1);
  const serviceFee = fee.value ? 1.05 : 1;
  const perPerson = (Number(bill.value) || 0) * (1 + tip / 100) * serviceFee / count;
  result.textContent = "\u20B1" + perPerson.toFixed(2);
}

tipButtons.forEach(button => button.addEventListener("click", () => {
  tip = Number(button.dataset.percent);
  tipButtons.forEach(item => item.classList.toggle("active", item === button));
  render();
}));
[bill, people].forEach(input => input.addEventListener("input", render));
fee.addEventListener("change", render);

document.querySelector("#reset").addEventListener("click", () => {
  bill.value = "2400";
  people.value = "6";
  fee.checked = false;
  render();
});

render();
