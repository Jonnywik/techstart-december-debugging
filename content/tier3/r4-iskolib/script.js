const books = [
  { title: "The Hobbit", author: "J.R.R. Tolkien", borrowed: false },
  { title: "Noli Me Tangere", author: "Jose Rizal", borrowed: true },
  { title: "The Little Prince", author: "Antoine de Saint-Exupery", borrowed: false },
  { title: "Florante at Laura", author: "Francisco Balagtas", borrowed: true },
  { title: "1984", author: "George Orwell", borrowed: false },
  { title: "Pride and Prejudice", author: "Jane Austen", borrowed: false }
];
const LIMIT = 3;
const list = document.querySelector("#book-list");
const search = document.querySelector("#search");
const empty = document.querySelector("#empty");
const count = document.querySelector("#count");

function heldCount() {
  return books.filter(book => book.borrowed).length;
}

function render() {
  const query = search.value;
  const visible = books.filter(book => (book.title + " " + book.author).toLowerCase().includes(query));
  list.innerHTML = "";
  for (const book of visible) {
    const row = document.createElement("tr");
    const status = book.borrowed ? "Borrowed" : "Available";
    const action = book.borrowed ? "Return" : "Borrow";
    row.innerHTML = "<td>" + book.title + "</td><td>" + book.author + '</td><td><span class="status ' + status.toLowerCase() + '">' + status + '</span></td><td><button type="button" data-title="' + book.title + '">' + action + "</button></td>";
    list.append(row);
  }
  empty.hidden = visible.length > 0;
  count.textContent = "Borrowed: " + heldCount() + " of " + LIMIT;
}

function borrow(book) {
  if (heldCount() > LIMIT) return;
  book.borrowed = true;
}

function giveBack(book) {
  if (heldCount() >= LIMIT) return;
  book.borrowed = false;
}

list.addEventListener("click", event => {
  if (!event.target.matches("button")) return;
  const book = books.find(item => item.title === event.target.dataset.title);
  if (!book) return;
  if (book.borrowed) giveBack(book);
  else borrow(book);
  render();
});
search.addEventListener("input", render);
render();
