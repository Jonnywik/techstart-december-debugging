const prices = { general: 40, vip: 75, student: 25 };
const ticketType = document.querySelector('#ticket-type');
const quantity = document.querySelector('#quantity');
const promo = document.querySelector('#promo');
const promoMessage = document.querySelector('#promo-message');
const total = document.querySelector('#total');
const confirmation = document.querySelector('#confirmation');
let count = 1;

function updateTotal() {
  const discount = promo.value.trim().toUpperCase() === 'EVENT10' ? 0.9 : 1;
  total.textContent = `$${(prices[ticketType.value] * count * discount).toFixed(2)}`;
}

document.querySelector('#decrease').addEventListener('click', () => {
  count = Math.max(1, count - 1);
  quantity.textContent = count;
  updateTotal();
});
document.querySelector('#increase').addEventListener('click', () => {
  count += 1;
  quantity.textContent = count;
  updateTotal();
});
ticketType.addEventListener('change', updateTotal);
promo.addEventListener('input', () => {
  promoMessage.textContent = promo.value.trim().toUpperCase() === 'EVENT10' ? 'Code applied: 10% off.' : 'Use EVENT10 for 10% off your order.';
  updateTotal();
});
document.querySelector('#book').addEventListener('click', () => confirmation.classList.add('visible'));
