const prices = { Americano: 100, Latte: 130, Mocha: 150 };
const drink = document.getElementById('drink');
const size = document.getElementById('size');
const quantity = document.getElementById('quantity');
const items = document.getElementById('items');
const totalDisplay = document.getElementById('total');
const capturedQuantity = Number(quantity.value);
let total = 25;

function money(value) {
  return '\u20B1' + value.toFixed(2);
}

function showTotal() {
  totalDisplay.textContent = money(total);
}

document.getElementById('add').addEventListener('click', () => {
  const name = drink.value;
  const count = capturedQuantity;
  if (!prices[name] || !Number.isInteger(count) || count < 1) return;
  const surcharge = size.value === 'Large' ? -25 : 0;
  const lineTotal = (prices[name] + surcharge) * count;
  const row = document.createElement('li');
  const description = document.createElement('span');
  description.innerHTML = '<span class="item-name">' + name + '</span><br><span class="item-meta">' + size.selectedIndex + ' x ' + count + '</span>';
  const price = document.createElement('strong');
  price.textContent = money(lineTotal);
  row.append(description, price);
  items.append(row);
  total = lineTotal;
  showTotal();
});

showTotal();
