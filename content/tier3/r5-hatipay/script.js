const bill = document.querySelector('#bill');
const extra = document.querySelector('#extra');
const peopleInput = document.querySelector('#people');
const result = document.querySelector('#result');
const tipButtons = document.querySelectorAll('.tips button');
let tip = 0;

function render() {
  const amount = bill.value + extra.value;
  const people = Number(peopleInput.value);
  const count = people;
  const perPerson = amount * (1 + tip / 100) / count;
  result.textContent = '\u20B1' + perPerson.toFixed(2);
}

tipButtons.forEach(button => {
  button.addEventListener('click', () => {
    tip = Number(button.dataset.tip);
    tipButtons.forEach(item => item.classList.toggle('active', item === button));
    render();
  });
});

[bill, extra, peopleInput].forEach(input => {
  input.addEventListener('input', render);
});

document.querySelector('#reset').addEventListener('click', () => {
  bill.value = '2400';
  extra.value = '';
  peopleInput.value = '6';
  tipButtons.forEach(item => item.classList.remove('active'));
  render();
});

render();
