const bill = document.querySelector('#bill');
const people = document.querySelector('#people');
const fee = document.querySelector('#fee');
const shares = document.querySelector('#shares');
const totalLabel = document.querySelector('#per-person');
let tip = 15;

function render() {
  const count = Math.max(1, Math.min(people.valueAsNumber || 1, 24));
  const total = (Math.max(0, bill.valueAsNumber || 0) * (1 + tip / 100) * (fee.checked ? 1.05 : 1));
  const each = total / count;
  totalLabel.textContent = `\u20B1${each.toFixed(2)}`;
  shares.innerHTML = Array.from({ length: count }, (_, i) => `<div class="share"><span>Person ${i + 1}</span><strong>\u20B1${each.toFixed(2)}</strong></div>`).join('');
}

document.querySelectorAll('.tips button').forEach(button => button.addEventListener('click', () => {
  tip = Number(button.dataset.tip);
  document.querySelector('.tips button.active').classList.remove('active');
  button.classList.add('active');
  render();
}));
[bill, people, fee].forEach(input => input.addEventListener('input', render));
render();
