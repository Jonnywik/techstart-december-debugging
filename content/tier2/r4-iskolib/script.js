const books = [
  { title: "The Little Prince", author: "Antoine de Saint-Exupery", borrowed: false },
  { title: "Noli Me Tangere", author: "Jose Rizal", borrowed: false },
  { title: "The Hobbit", author: "J.R.R. Tolkien", borrowed: true },
  { title: "Pride and Prejudice", author: "Jane Austen", borrowed: false },
  { title: "El Filibusterismo", author: "Jose Rizal", borrowed: true }
];
const list = document.querySelector("#book-list");
const search = document.querySelector("#search");
const empty = document.querySelector("#empty");

function render() {
  const query = search.value.trim().toLowerCase();
  const visible = books.filter(book => (book.title + " " + book.author).toLowerCase().includes(query));
  empty.hidden = visible.length > 0;
  visible.forEach(book => {
    const row = document.createElement("tr");
    const status = book.borrowed ? "Borrowed" : "Available";
    const action = book.borrowed ? "" : '<button type="button" data-title="' + book.title + '">Borrow</button>';
    row.innerHTML = "<td>" + book.title + "</td><td>" + book.author + '</td><td><span class="status ' + status.toLowerCase() + '">' + status + "</span></td><td>" + action + "</td>";
    list.append(row);
  });
}

function borrow(event) {
  const book = books.find(item => item.title === event.target.dataset.title);
  book.borrowed = true;
  render();
}

search.addEventListener("change", render);
render();
list.querySelectorAll("button").forEach(button => button.addEventListener("click", borrow));
