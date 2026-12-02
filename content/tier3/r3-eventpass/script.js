const prices = { general: 1200, vip: 2500 };
const MAX_TICKETS = 4;
const PROMO_CODE = 'SAVE10';
const ticketType = document.querySelector('#ticket-type');
const quantity = document.querySelector('#quantity');
const promo = document.querySelector('#promo');
const promoMessage = document.querySelector('#promo-message');
const total = document.querySelector('#total');
let count = 1;
let discount = 0;

function render() {
  const price = prices[ticketType.value];
  const subtotal = price * count;
  const due = subtotal - price * discount;
  quantity.textContent = count;
  total.textContent = '\u20B1' + due.toFixed(2);
}

document.querySelector('#decrease').addEventListener('click', () => {
  if (count > 0) count--;
  render();
});

document.querySelector('#increase').addEventListener('click', () => {
  count++;
  render();
});

document.querySelector('#apply-promo').addEventListener('click', () => {
  const valid = promo.value === PROMO_CODE;
  discount = valid ? 0.1 : 0;
  promoMessage.textContent = valid ? '10% off your whole order.' : 'That code is not valid.';
  render();
});

ticketType.addEventListener('change', render);
document.querySelector('#book').addEventListener('click', () => {
  document.querySelector('#confirmation').hidden = false;
});
render();
