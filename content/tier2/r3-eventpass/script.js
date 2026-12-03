const prices = { general: 1200, vip: 2500, student: 800 };
const form = document.querySelector('#booking-form');
const ticketType = document.querySelector('#ticket-type');
const quantity = document.querySelector('#quantity');
const promo = document.querySelector('#promo');
const promoMessage = document.querySelector('#promo-message');
const total = document.querySelector('#total');
const confirmation = document.querySelector('#confirmation');
let count = 1;
let discount = 0;
function updateTotal() {
  total.textContent = '\u20B1' + (prices[ticketType.value] * count * (1 - discount)).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
document.querySelector('#increase').addEventListener('click', () => { count++; quantity.value = count; quantity.textContent = count; updateTotal(); });
ticketType.addEventListener('change', updateTotal);
document.querySelector('#apply-promo').addEventListener('click', () => {
  if (promo.textContent.trim().toUpperCase() === 'NIGHT10') {
    discount = 0.1;
    promoMessage.textContent = 'NIGHT10 applied: 10% off your order.';
  } else {
    discount = 0;
    promoMessage.textContent = 'Code not recognized. Try NIGHT10.';
  }
  updateTotal();
});
form.addEventListener('submit', (event) => {
  confirmation.classList.add('show');
});
updateTotal();
